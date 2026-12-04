import * as THREE from 'three';
import { MH, MW, T, Tile } from '../config';
import type { Level } from '../world/level';
import { isSolid } from '../world/world';
import { ball, box, merge, rigMaterial, tube } from './rig';
import { occluder, seeThrough } from './see';
import { canvasTexture, rgba } from './util';

/**
 * The stage's city in 3D, built once per level. The baked 2D map is the ground texture and also the
 * roof art (each building's top face is mapped to its patch of the map), so everything painted for 2D
 * carries over; buildings, walls, fences and props are extruded from the collision grid.
 */
export interface City3D {
  group: THREE.Group;
  /** Building footprints (tiles) and heights, for the camera's see-through check. */
  dispose(): void;
}

/** One brick wall, two windows a floor, every tile; a few windows lit. 4×4 tiles per repeat. */
function facadeTextures() {
  const S = 256, TILE = 64;
  const lit: [number, number][] = [];
  const map = canvasTexture(S, S, (c) => {
    c.fillStyle = '#d6d2ca'; c.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 4) { c.fillStyle = `rgba(0,0,0,${0.04 + ((y * 7) % 5) * 0.012})`; c.fillRect(0, y, S, 2); }
    for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) for (let k = 0; k < 2; k++) {
      const x = tx * TILE + 10 + k * 28, y = ty * TILE + 18;
      c.fillStyle = '#3a3e46'; c.fillRect(x - 2, y - 2, 20, 30);
      c.fillStyle = '#1a1d24'; c.fillRect(x, y, 16, 26);
      if (((tx * 7 + ty * 13 + k * 5) % 11) === 0) lit.push([x, y]);
      else if (((tx * 3 + ty * 5 + k) % 4) === 0) { c.fillStyle = '#4a3a30'; c.fillRect(x, y, 16, 26); } // boarded up
    }
  });
  const emissive = canvasTexture(S, S, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, S, S);
    for (const [x, y] of lit) { c.fillStyle = '#ffc070'; c.fillRect(x, y, 16, 26); c.fillStyle = '#ffe0a8'; c.fillRect(x + 3, y + 3, 10, 8); }
  });
  for (const t of [map, emissive]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
  return { map, emissive };
}

/** Corrugated steel for containers, walls and fences: tinted per vertex. */
function plainTexture() {
  const t = canvasTexture(64, 64, (c) => {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x += 8) { c.fillStyle = 'rgba(0,0,0,.18)'; c.fillRect(x, 0, 3, 64); }
    c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(0, 60, 64, 4);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Accumulates quads into three groups: 0 roofs (ground texture), 1 facades, 2 plain sides. */
class BoxBuilder {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = [];
  groups: number[][] = [[], [], []];
  private quad(g: number, c: number[][], n: number[], uvs: number[][], rgb: number[]) {
    const base = this.pos.length / 3;
    const e1 = c[1].map((v, i) => v - c[0][i]), e2 = c[2].map((v, i) => v - c[0][i]);
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0;
    for (let i = 0; i < 4; i++) { this.pos.push(...c[i]); this.nrm.push(...n); this.uv.push(...uvs[i]); this.col.push(...rgb); }
    const idx = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const k of idx) this.groups[g].push(base + k);
  }
  /** Box over tiles [x0, x1] × [z0, z1] (tile units), height h. */
  add(x0: number, z0: number, x1: number, z1: number, h: number, side: number, rgb: number[], topGroup = 0, topRgb = [1, 1, 1]) {
    const gu = (x: number) => x / MW, gv = (z: number) => 1 - z / MH;
    this.quad(topGroup, [[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]], [0, 1, 0],
      topGroup === 0 ? [[gu(x0), gv(z0)], [gu(x1), gv(z0)], [gu(x1), gv(z1)], [gu(x0), gv(z1)]] : [[0, 0], [1, 0], [1, 1], [0, 1]], topRgb);
    const r = side === 1 ? 4 : 1;
    const wall = (a: number[], b: number[], n: number[]) => {
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      this.quad(side, [[a[0], 0, a[2]], [b[0], 0, b[2]], [b[0], h, b[2]], [a[0], h, a[2]]], n, [[0, 0], [len / r, 0], [len / r, h / r], [0, h / r]], rgb);
    };
    wall([x0, 0, z1], [x1, 0, z1], [0, 0, 1]);
    wall([x1, 0, z0], [x0, 0, z0], [0, 0, -1]);
    wall([x0, 0, z0], [x0, 0, z1], [-1, 0, 0]);
    wall([x1, 0, z1], [x1, 0, z0], [1, 0, 0]);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const idx: number[] = [];
    this.groups.forEach((gr, i) => { g.addGroup(idx.length, gr.length, i); idx.push(...gr); });
    g.setIndex(idx);
    return g;
  }
}

/**
 * Building height in tiles: base, plus up to `perShade` by the roof's shade seed and `perSize` per tile
 * of its short side. Kept low: from the 30° camera a building hides a strip behind it about 1.7× its
 * height, so this keeps it to two or three tiles; silhouettes show whoever is in it.
 */
const HEIGHT = { base: 1.15, perShade: 0.9, perSize: 0.05 };

const hsl = (h: number, s: number, l: number) => {
  const c = new THREE.Color().setHSL(h / 360, s / 100, Math.max(0, Math.min(1, l / 100)), THREE.SRGBColorSpace);
  return [c.r, c.g, c.b];
};

/** Ground lightmap: every street lamp and burning wreck as a soft pool of its colour, 8 px per tile. */
function lightmap(level: Level) {
  const S = 8;
  return canvasTexture(MW * S, MH * S, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, MW * S, MH * S);
    c.globalCompositeOperation = 'lighter';
    for (const L of level.layers?.lights ?? []) {
      const x = (L.x / T) * S, y = (L.y / T) * S, r = (L.r / T) * S * 1.1, a = L.broken ? 0.55 : L.kind === 'fire' ? 0.7 : 0.85;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${L.rgb},${a})`); g.addColorStop(0.45, `rgba(${L.rgb},${a * 0.45})`); g.addColorStop(1, `rgba(${L.rgb},0)`);
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
  });
}

export function buildCity(level: Level, shadows: boolean): City3D {
  const group = new THREE.Group();
  const disposables: { dispose(): void }[] = [];
  const keep = <D extends { dispose(): void }>(d: D) => { disposables.push(d); return d; };
  const layers = level.layers!;
  const theme = level.stage.theme, city = level.world.city, grid = city.grid;
  const tile = (x: number, y: number) => (x < 0 || y < 0 || x >= MW || y >= MH ? Tile.Wall : grid[y * MW + x]);
  const sea = city.decor.sea;
  const seaWall = (x: number, y: number) => (y === 0 && sea.n) || (y === MH - 1 && sea.s) || (x === 0 && sea.w) || (x === MW - 1 && sea.e);

  // Ground: the baked map, lit by the lamp pools
  const groundTex = keep(new THREE.CanvasTexture(layers.ground));
  groundTex.colorSpace = THREE.SRGBColorSpace; groundTex.anisotropy = 8;
  const lm = keep(lightmap(level));
  const groundMat = keep(new THREE.MeshLambertMaterial({ map: groundTex, lightMap: lm, lightMapIntensity: 3.2 }));
  const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(MW, MH)), groundMat);
  ground.rotation.x = -Math.PI / 2; ground.position.set(MW / 2, 0, MH / 2);
  ground.receiveShadow = shadows;
  group.add(ground);
  // Beyond the map edge: plain dark ground so the tilted camera never sees the void
  const out = new THREE.Mesh(keep(new THREE.PlaneGeometry(MW * 4, MH * 4)), keep(new THREE.MeshBasicMaterial({ color: 0x07080b })));
  out.rotation.x = -Math.PI / 2; out.position.set(MW / 2, -0.02, MH / 2);
  group.add(out);

  // Buildings: one box per roof, extra tiles as single-tile blocks
  const bb = new BoxBuilder();
  const covered = new Uint8Array(MW * MH);
  const { hue, sat, base } = theme.roof;
  for (const o of city.roofs) {
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) covered[y * MW + x] = 1;
    if (o.tint !== undefined) {
      bb.add(o.x + 0.05, o.y + 0.05, o.x + o.w - 0.05, o.y + o.h - 0.05, 1.1, 2, hsl(o.tint, 38, 22 + o.s * 8));
      continue;
    }
    const h = HEIGHT.base + o.s * HEIGHT.perShade + Math.min(o.w, o.h) * HEIGHT.perSize;
    bb.add(o.x, o.y, o.x + o.w, o.y + o.h, h, 1, hsl(hue, sat * 0.7, (base + o.s * 7) * 1.6 + 8));
  }
  const wallRgb = rgba(theme.wall[0]).slice(0, 3), fenceRgb = rgba(theme.fence ?? '#8a9198').slice(0, 3);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = tile(x, y);
    if (t === Tile.Building && !covered[y * MW + x]) bb.add(x, y, x + 1, y + 1, 1.8, 1, hsl(hue, sat * 0.7, base * 1.6 + 8));
    else if (t === Tile.Wall && !seaWall(x, y)) bb.add(x, y, x + 1, y + 1, 1.15, 2, wallRgb, 0);
    else if (t === Tile.Fence) {
      const solid = (tx: number, ty: number) => tile(tx, ty) === Tile.Fence || isSolid(tile(tx, ty));
      const horiz = +solid(x - 1, y) + +solid(x + 1, y) >= +solid(x, y - 1) + +solid(x, y + 1);
      if (horiz) bb.add(x, y + 0.44, x + 1, y + 0.56, 0.85, 2, fenceRgb, 2, fenceRgb);
      else bb.add(x + 0.44, y, x + 0.56, y + 1, 0.85, 2, fenceRgb, 2, fenceRgb);
    }
  }
  const fac = facadeTextures(); keep(fac.map); keep(fac.emissive);
  const plain = keep(plainTexture());
  const roofMat = keep(occluder(seeThrough(new THREE.MeshLambertMaterial({ map: groundTex, lightMap: lm, lightMapIntensity: 1.2 }))));
  const facadeMat = keep(occluder(seeThrough(new THREE.MeshLambertMaterial({ map: fac.map, vertexColors: true, emissiveMap: fac.emissive, emissive: 0xffffff, emissiveIntensity: 0.9 }))));
  const plainMat = keep(occluder(seeThrough(new THREE.MeshLambertMaterial({ map: plain, vertexColors: true }))));
  const blocks = new THREE.Mesh(keep(bb.build()), [roofMat, facadeMat, plainMat]);
  blocks.castShadow = shadows; blocks.receiveShadow = shadows;
  group.add(blocks);

  // Props: trees, crates or barrels on park tiles; palms; lamp posts
  const props: THREE.BufferGeometry[] = [];
  const tree = (x: number, y: number, k: number) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T, s = 0.85 + ((k * 0.618) % 1) * 0.35;
    props.push(tube(2.5, 3.5, 22, '#3a2c20', { at: [cx, 11, cz], seg: 6 }));
    props.push(ball(15 * s, '#2f4a2a', { at: [cx, 30 * s, cz], seg: 7, sy: 0.85 }));
    props.push(ball(10 * s, '#3c5c33', { at: [cx - 4, 38 * s, cz - 3], seg: 6 }));
  };
  city.trees.forEach(([x, y], k) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T;
    if (theme.props === 'trees') tree(x, y, k);
    else if (theme.props === 'barrels') {
      for (const [ox, oz] of [[-7, -6], [6, -4], [-1, 7]]) props.push(tube(7, 7, 18, k % 2 ? '#5a3a2a' : '#3a4a5a', { at: [cx + ox, 9, cz + oz], seg: 8 }));
    } else props.push(box(26, 22, 26, '#6b5236', { at: [cx, 11, cz] }), box(27, 3, 27, '#4f3c28', { at: [cx, 16, cz] }));
  });
  city.decor.palms.forEach(([x, y], k) => tree(x, y, k + 7));
  // Lamp posts are thin: they never need cutting away round the survivor, so they get their own mesh.
  const lamps: THREE.BufferGeometry[] = [];
  for (const L of layers.lights) {
    if (L.kind !== 'lamp') continue;
    lamps.push(tube(1.6, 2.2, 58, '#3c3f47', { at: [L.x, 29, L.y], seg: 5 }));
    lamps.push(box(12, 4, 8, '#5a5e68', { at: [L.x, 59, L.y] }));
    lamps.push(box(8, 1.5, 5, '#fff1c8', { at: [L.x, 56.6, L.y], glow: 1 }));
  }
  for (const [list, cut] of [[props, true], [lamps, false]] as const) {
    if (!list.length) continue;
    const g = merge(...list);
    g.scale(1 / T, 1 / T, 1 / T);
    const mat = rigMaterial(false);
    const m = new THREE.Mesh(keep(g), keep(cut ? occluder(seeThrough(mat)) : mat));
    m.castShadow = shadows;
    m.name = cut ? 'props' : 'lamps';
    group.add(m);
  }

  return {
    group,
    dispose() { for (const d of disposables) d.dispose(); group.removeFromParent(); },
  };
}
