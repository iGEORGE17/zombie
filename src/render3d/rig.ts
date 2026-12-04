import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rgba, tmp, U } from './util';

/**
 * Low-poly characters made from primitives, drawn with one InstancedMesh per body part per kind,
 * so a horde of 80 walkers costs the same few draw calls as one. Units inside a rig are world px
 * (the numbers line up with src/render/draw.ts); the root scales them to tiles.
 * Rig space: +x forward (the way it faces), +y up, +z its right.
 */

/** Everything a pose can depend on. */
export interface ActorState {
  x: number; y: number; ang: number; r: number;
  step: number; wob: number; t: number;
  /** 0..1 hit flash (white), wind-up telegraph left (s), boss phase, whether it lies dead. */
  hit: number; windup: number; phase: number; dead: boolean;
  /** Clothing colour index (infected). */
  tint: number;
  /** Corpse: seconds left (sinks into the ground at the end). */
  life: number;
  /** Player only: weapon in hand, firepower level, bat swing left (s). */
  weapon?: string; power?: number; swing?: number;
}

export interface Pose { rx: number; ry: number; rz: number; px: number; py: number; pz: number; s: number; sx?: number; sy?: number; sz?: number }
export interface PartDef {
  geo: THREE.BufferGeometry;
  /** Joint position in rig space (px). */
  at: [number, number, number];
  /** Multiply by the per-instance colour (clothes, rage). */
  tint?: boolean;
  pose?: (a: ActorState, o: Pose) => void;
  when?: (a: ActorState) => boolean;
}
export interface RigDef {
  parts: PartDef[];
  /** Per-instance colour for tinted parts. */
  tint?: (a: ActorState) => string;
}

// ---------- geometry pieces ----------

type V3 = [number, number, number];
interface PieceOpts { at?: V3; rot?: V3; glow?: number }

function paint(g: THREE.BufferGeometry, css: string, glow = 0) {
  const n = g.attributes.position.count, [r, gg, b] = rgba(css);
  const col = new Float32Array(n * 3), gl = new Float32Array(n).fill(glow);
  for (let i = 0; i < n; i++) { col[i * 3] = r; col[i * 3 + 1] = gg; col[i * 3 + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('glow', new THREE.BufferAttribute(gl, 1));
  return g;
}
function place(g: THREE.BufferGeometry, o: PieceOpts) {
  if (o.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.rot)));
  if (o.at) g.translate(...o.at);
  return g;
}
const strip = (g: THREE.BufferGeometry) => { g.deleteAttribute('uv'); return g; };

/** Box w (x, forward) × h (y) × d (z). */
export const box = (w: number, h: number, d: number, css: string, o: PieceOpts = {}) =>
  place(paint(strip(new THREE.BoxGeometry(w, h, d)), css, o.glow), o);
export const ball = (r: number, css: string, o: PieceOpts & { seg?: number; sy?: number } = {}) => {
  const g = strip(new THREE.SphereGeometry(r, o.seg ?? 8, Math.max(4, Math.round((o.seg ?? 8) * 0.6))));
  if (o.sy) g.scale(1, o.sy, 1);
  return place(paint(g, css, o.glow), o);
};
/** Upright cylinder (or cone when rTop ≠ rBottom). */
export const tube = (rTop: number, rBot: number, h: number, css: string, o: PieceOpts & { seg?: number } = {}) =>
  place(paint(strip(new THREE.CylinderGeometry(rTop, rBot, h, o.seg ?? 8)), css, o.glow), o);
/** Limb hanging down from its joint: a capsule of length `len` whose top sits at the origin. */
export const limb = (rad: number, len: number, css: string, o: PieceOpts = {}) => {
  const g = strip(new THREE.CapsuleGeometry(rad, Math.max(0.01, len - rad * 2), 3, 6));
  g.translate(0, -len / 2, 0);
  return place(paint(g, css, o.glow), o);
};

export const merge = (...gs: THREE.BufferGeometry[]) => {
  const m = mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)));
  if (!m) throw new Error('rig merge failed');
  return m;
};

// ---------- material ----------

/**
 * Lambert with vertex colours, plus two extras: a per-vertex `glow` (eyes, flames, veins: shown at
 * full colour whatever the light) and a per-instance `iFlash` that washes the part white on a hit.
 */
export function rigMaterial(instanced = true) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float glow;\n${instanced ? 'attribute float iFlash;' : ''}\nvarying float vGlow;\nvarying float vFlash;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvGlow = glow;\nvFlash = ${instanced ? 'iFlash' : '0.0'};`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;\nvarying float vFlash;')
      .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, diffuseColor.rgb, vGlow);\noutgoingLight = mix(outgoingLight, vec3(1.0), vFlash);\n#include <opaque_fragment>');
  };
  // Instanced and plain variants build different shaders from the same function source: keep their programs apart.
  m.customProgramCacheKey = () => `rig-${instanced}`;
  return m;
}

// ---------- instancing ----------

const ZERO: Pose = { rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0, s: 1 };

export class InstancedRig {
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly flash: THREE.InstancedBufferAttribute[] = [];
  private readonly counts: number[];
  private readonly pose: Pose = { ...ZERO };

  private readonly ghosts: THREE.InstancedMesh[] = [];

  /** `ghost`: material for the see-through silhouette where buildings hide it (null: none). */
  constructor(readonly def: RigDef, readonly capacity: number, material: THREE.Material, group: THREE.Object3D, shadows: boolean, ghost: THREE.Material | null) {
    for (const p of def.parts) {
      const geo = p.geo.clone();
      const f = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
      f.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('iFlash', f);
      const m = new THREE.InstancedMesh(geo, material, capacity);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (p.tint) m.setColorAt(0, new THREE.Color(1, 1, 1));
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = shadows;
      group.add(m);
      this.meshes.push(m);
      if (ghost) {
        const gm = new THREE.InstancedMesh(geo, ghost, capacity);
        gm.instanceMatrix = m.instanceMatrix; // same transforms, drawn again where hidden
        gm.count = 0; gm.frustumCulled = false; gm.renderOrder = 10;
        group.add(gm);
        this.ghosts.push(gm);
      }
      this.flash.push(f);
    }
    this.counts = def.parts.map(() => 0);
  }

  begin() { this.counts.fill(0); }

  /** Add one actor. `root` already holds position, facing and size; `lift` is applied by the caller. */
  add(a: ActorState, root: THREE.Matrix4) {
    const { def, pose: o } = this;
    const tint = def.tint ? tmp.c.set(...(rgba(def.tint(a)).slice(0, 3) as [number, number, number])) : null;
    const fl = Math.min(1, a.hit * 8) * 0.85;
    for (let i = 0; i < def.parts.length; i++) {
      const p = def.parts[i], n = this.counts[i];
      if (n >= this.capacity || (p.when && !p.when(a))) continue;
      Object.assign(o, ZERO); o.sx = o.sy = o.sz = undefined;
      p.pose?.(a, o);
      tmp.e.set(o.rx, o.ry, o.rz);
      tmp.q.setFromEuler(tmp.e);
      tmp.v.set(p.at[0] + o.px, p.at[1] + o.py, p.at[2] + o.pz);
      tmp.s.set(o.sx ?? o.s, o.sy ?? o.s, o.sz ?? o.s);
      tmp.m2.compose(tmp.v, tmp.q, tmp.s).premultiply(root);
      const mesh = this.meshes[i];
      mesh.setMatrixAt(n, tmp.m2);
      if (p.tint && tint) mesh.setColorAt(n, tint);
      this.flash[i].array[n] = fl;
      this.counts[i] = n + 1;
    }
  }

  end() {
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      m.count = this.counts[i];
      if (this.ghosts[i]) this.ghosts[i].count = this.counts[i];
      if (m.count) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        this.flash[i].needsUpdate = true;
      }
    }
  }

  setShadows(on: boolean) { for (const m of this.meshes) m.castShadow = on; }

  dispose() { for (const m of this.meshes) { m.geometry.dispose(); m.removeFromParent(); } for (const g of this.ghosts) g.removeFromParent(); }
}

/** Root transform: stand at (x, y) facing `ang`, scaled px → tiles, with an optional squash and a corpse's lie-down. */
export function rootMatrix(out: THREE.Matrix4, a: ActorState, squash: { y: number; xz: number }, liftPx = 0) {
  tmp.v.set(a.x * U, liftPx * U, a.y * U);
  tmp.e.set(0, -a.ang, a.dead ? -Math.PI / 2 : 0, 'YXZ');
  tmp.q.setFromEuler(tmp.e);
  tmp.s.set(U * squash.xz, U * squash.y, U * squash.xz);
  return out.compose(tmp.v, tmp.q, tmp.s);
}
