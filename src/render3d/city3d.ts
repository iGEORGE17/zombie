import * as THREE from 'three';
import { RepeatWrapping } from 'three';
import { MH, MW, T, Tile } from '../config';
import type { Level } from '../world/level';
import { isRoad, isSolid } from '../world/world';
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

/** Rusted corrugated zinc: ridges with streaks of rust, tinted per building. */
function zincTexture() {
  const t = canvasTexture(64, 64, (c) => {
    c.fillStyle = '#d8cfc4'; c.fillRect(0, 0, 64, 64);
    for (let x = 0; x < 64; x += 6) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x, 0, 2, 64); c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x + 3, 0, 1, 64); }
    for (let k = 0; k < 14; k++) { c.fillStyle = `rgba(90,40,15,${0.18 + (k % 3) * 0.08})`; c.fillRect((k * 23) % 64, (k * 37) % 64, 3 + (k % 4), 10 + (k % 5) * 6); }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** Mud-brick wall: rough earth with a few small dark openings (no glass); 4×4 tiles per repeat. */
function mudTextures() {
  const S = 256, TILE = 64, lit: [number, number][] = [];
  const map = canvasTexture(S, S, (c) => {
    c.fillStyle = '#d9c2a0'; c.fillRect(0, 0, S, S);
    for (let k = 0; k < 900; k++) { c.fillStyle = `rgba(${k % 2 ? '120,80,45' : '255,240,210'},${0.05 + (k % 5) * 0.015})`; c.fillRect((k * 53) % S, (k * 97) % S, 2 + (k % 7), 1 + (k % 3)); }
    for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
      if ((tx * 5 + ty * 3) % 3 === 0) continue;
      const x = tx * TILE + 24, y = ty * TILE + 22;
      c.fillStyle = '#2a1c12'; c.fillRect(x, y, 14, 18);
      c.fillStyle = 'rgba(120,80,45,.5)'; c.fillRect(x - 2, y - 3, 18, 3);
      if ((tx * 7 + ty * 11) % 9 === 0) lit.push([x, y]);
    }
  });
  const emissive = canvasTexture(S, S, (c) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, S, S);
    for (const [x, y] of lit) { c.fillStyle = '#c8782c'; c.fillRect(x + 2, y + 4, 10, 12); } // a lantern inside
  });
  for (const t of [map, emissive]) { t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 4; }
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

/** Accumulates faces into groups: 0 roofs (ground texture), 1 facades, 2 plain, 3 corrugated zinc, 4 mud walls. */
class BoxBuilder {
  pos: number[] = []; nrm: number[] = []; uv: number[] = []; col: number[] = [];
  groups: number[][] = [[], [], [], [], []];
  private tri(g: number, c: number[][], uvs: number[][], rgb: number[]) {
    const base = this.pos.length / 3;
    const e1 = c[1].map((v, i) => v - c[0][i]), e2 = c[2].map((v, i) => v - c[0][i]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    for (let i = 0; i < 3; i++) { this.pos.push(...c[i]); this.nrm.push(n[0] / l, n[1] / l, n[2] / l); this.uv.push(...uvs[i]); this.col.push(...rgb); }
    this.groups[g].push(base, base + 1, base + 2);
  }
  /**
   * Corrugated gable roof on top of a box at height h, ridge along the longer side, `rise` tiles high,
   * with a little overhang. Both slopes and both gable ends face outward.
   */
  gable(x0: number, z0: number, x1: number, z1: number, h: number, rise: number, rgb: number[], wallRgb: number[]) {
    const o = 0.12, alongX = x1 - x0 >= z1 - z0;
    const X0 = x0 - o, X1 = x1 + o, Z0 = z0 - o, Z1 = z1 + o, H = h + rise;
    if (alongX) {
      const zm = (z0 + z1) / 2, run = Math.hypot(zm - Z0, rise);
      this.quad(3, [[X0, h, Z0], [X1, h, Z0], [X1, H, zm], [X0, H, zm]], [0, (zm - Z0) / run, -rise / run], [[X0 * 3, 0], [X1 * 3, 0], [X1 * 3, 1], [X0 * 3, 1]], rgb);
      this.quad(3, [[X1, h, Z1], [X0, h, Z1], [X0, H, zm], [X1, H, zm]], [0, (Z1 - zm) / run, rise / run], [[X1 * 3, 0], [X0 * 3, 0], [X0 * 3, 1], [X1 * 3, 1]], rgb);
      this.tri(2, [[x0, h, z1], [x0, h, z0], [x0, H - 0.02, zm]], [[0, 0], [1, 0], [0.5, 1]], wallRgb);
      this.tri(2, [[x1, h, z0], [x1, h, z1], [x1, H - 0.02, zm]], [[0, 0], [1, 0], [0.5, 1]], wallRgb);
    } else {
      const xm = (x0 + x1) / 2, run = Math.hypot(xm - X0, rise);
      this.quad(3, [[X0, h, Z1], [X0, h, Z0], [xm, H, Z0], [xm, H, Z1]], [-rise / run, (xm - X0) / run, 0], [[Z1 * 3, 0], [Z0 * 3, 0], [Z0 * 3, 1], [Z1 * 3, 1]], rgb);
      this.quad(3, [[X1, h, Z0], [X1, h, Z1], [xm, H, Z1], [xm, H, Z0]], [rise / run, (X1 - xm) / run, 0], [[Z0 * 3, 0], [Z1 * 3, 0], [Z1 * 3, 1], [Z0 * 3, 1]], rgb);
      this.tri(2, [[x0, h, z0], [x1, h, z0], [xm, H - 0.02, z0]], [[0, 0], [1, 0], [0.5, 1]], wallRgb);
      this.tri(2, [[x1, h, z1], [x0, h, z1], [xm, H - 0.02, z1]], [[0, 0], [1, 0], [0.5, 1]], wallRgb);
    }
  }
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
    // topGroup -1: no top (a gable roof goes on instead)
    if (topGroup >= 0) this.quad(topGroup, [[x0, h, z0], [x1, h, z0], [x1, h, z1], [x0, h, z1]], [0, 1, 0],
      topGroup === 0 ? [[gu(x0), gv(z0)], [gu(x1), gv(z0)], [gu(x1), gv(z1)], [gu(x0), gv(z1)]] : [[0, 0], [1, 0], [1, 1], [0, 1]], topRgb);
    const r = side === 1 || side === 4 ? 4 : 1;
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
 * of its short side. From the 50° camera a building hides a strip behind it about 0.84× its height,
 * so they can stand nearly full height; silhouettes show whoever is in that strip.
 */
const HEIGHT = { base: 1.55, perShade: 1.2, perSize: 0.07 };

/** Mud colour as CSS for the pinnacles (they're built by the prop helpers, which take CSS colours). */
const PAINT_MUD = (rgb: number[]) => `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) ** (1 / 2.2) * 255).toString(16).padStart(2, '0')).join('')}`;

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

  // Buildings: one per roof rect, extra tiles as single-tile blocks, in the stage's style
  const bb = new BoxBuilder();
  const extras: THREE.BufferGeometry[] = []; // crenellations, huts: merged in with the props below
  const covered = new Uint8Array(MW * MH);
  const { hue, sat, base } = theme.roof;
  const style = theme.build ?? 'concrete';
  /** Painted walls in a Nigerian street: cream, ochre, faded green, sky blue, pink, at night brightness. */
  const PAINT = ['#b9a47e', '#b08458', '#7f9585', '#7d93a6', '#a98a8a', '#a59b86'];
  const building = (x0: number, z0: number, x1: number, z1: number, s: number) => {
    const short = Math.min(x1 - x0, z1 - z0);
    if (style === 'zinc') {
      // One- and two-storey compounds under rusted zinc gables
      const h = 1.15 + s * 0.8 + short * 0.03, paint = rgba(PAINT[Math.floor(s * 97) % PAINT.length]).slice(0, 3);
      bb.add(x0, z0, x1, z1, h, 1, paint, -1);
      bb.gable(x0, z0, x1, z1, h, Math.min(0.9, short * 0.22 + 0.25), hsl(hue, sat, base + 16 + s * 10), paint);
    } else if (style === 'mud') {
      // Flat-roofed adobe with pointed pinnacles on the corners and along the parapet
      const h = 1.05 + s * 0.55, mud = hsl(hue, sat * 0.8, base + 16 + s * 8);
      bb.add(x0, z0, x1, z1, h, 4, mud, 2, hsl(hue, sat * 0.7, base + 20 + s * 6));
      const px = (x: number, z: number) => extras.push(tube(0.1 * T, 3.2, 0.42 * T, PAINT_MUD(mud), { at: [x * T, (h + 0.18) * T, z * T], seg: 4 }));
      for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) px(x + (x === x0 ? 0.12 : -0.12), z + (z === z0 ? 0.12 : -0.12));
      for (let x = x0 + 1.5; x < x1 - 1; x += 1.5) { px(x, z0 + 0.1); px(x, z1 - 0.1); }
    } else if (style === 'huts') {
      // A walled yard of packed earth with round mud huts under conical thatch
      bb.add(x0, z0, x1, z1, 0.02, 2, hsl(30, 25, 22), 2, hsl(30, 25, 24));
      const wall = hsl(28, 30, 30);
      bb.add(x0, z0, x1, z0 + 0.14, 0.5, 2, wall, 2, wall); bb.add(x0, z1 - 0.14, x1, z1, 0.5, 2, wall, 2, wall);
      bb.add(x0, z0, x0 + 0.14, z1, 0.5, 2, wall, 2, wall); bb.add(x1 - 0.14, z0, x1, z1, 0.5, 2, wall, 2, wall);
      const nx = Math.max(1, Math.round((x1 - x0) / 1.7)), nz = Math.max(1, Math.round((z1 - z0) / 1.7));
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const k = (i * 7 + j * 13 + Math.floor(s * 50)) % 5;
        if (nx * nz > 2 && k === 0) continue; // an open patch of yard
        const cx = (x0 + ((i + 0.5) * (x1 - x0)) / nx) * T, cz = (z0 + ((j + 0.5) * (z1 - z0)) / nz) * T, r = (0.5 + (k % 3) * 0.06) * T;
        extras.push(tube(r, r * 1.04, 0.85 * T, '#8a6a48', { at: [cx, 0.42 * T, cz], seg: 10 }));
        extras.push(tube(1.5, r * 1.45, 0.95 * T, k % 2 ? '#9a8450' : '#8a7444', { at: [cx, (0.85 + 0.47) * T, cz], seg: 10 }));
        extras.push(box(3, 0.5 * T, r * 0.7, '#1e140c', { at: [cx + r * 1.01, 0.3 * T, cz] })); // doorway
      }
    } else {
      const h = HEIGHT.base + s * HEIGHT.perShade + short * HEIGHT.perSize;
      bb.add(x0, z0, x1, z1, h, 1, hsl(hue, sat * 0.7, (base + s * 7) * 1.6 + 8));
    }
  };
  for (const o of city.roofs) {
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) covered[y * MW + x] = 1;
    if (o.tint !== undefined) {
      bb.add(o.x + 0.05, o.y + 0.05, o.x + o.w - 0.05, o.y + o.h - 0.05, 1.1, 2, hsl(o.tint, 38, 22 + o.s * 8));
      continue;
    }
    building(o.x, o.y, o.x + o.w, o.y + o.h, o.s);
  }
  const wallRgb = rgba(theme.wall[0]).slice(0, 3), fenceRgb = rgba(theme.fence ?? '#8a9198').slice(0, 3);
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    const t = tile(x, y);
    if (t === Tile.Building && !covered[y * MW + x]) building(x, y, x + 1, y + 1, ((x * 7 + y * 13) % 10) / 10);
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
  const zincMat = keep(occluder(seeThrough(new THREE.MeshLambertMaterial({ map: keep(zincTexture()), vertexColors: true, side: THREE.DoubleSide }))));
  const mud = mudTextures(); keep(mud.map); keep(mud.emissive);
  const mudMat = keep(occluder(seeThrough(new THREE.MeshLambertMaterial({ map: mud.map, vertexColors: true, emissiveMap: mud.emissive, emissive: 0xffffff, emissiveIntensity: 0.8 }))));
  const blocks = new THREE.Mesh(keep(bb.build()), [roofMat, facadeMat, plainMat, zincMat, mudMat]);
  blocks.castShadow = shadows; blocks.receiveShadow = shadows;
  group.add(blocks);

  // Props: trees, crates or barrels on park tiles; palms; lamp posts
  const props: THREE.BufferGeometry[] = [...extras];
  /** Mango/neem: a short trunk under a dense, rounded crown. */
  const tree = (x: number, y: number, k: number) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T, s = 0.85 + ((k * 0.618) % 1) * 0.35;
    props.push(tube(2.5, 3.5, 22, '#3a2c20', { at: [cx, 11, cz], seg: 6 }));
    props.push(ball(15 * s, '#2f4a2a', { at: [cx, 30 * s, cz], seg: 7, sy: 0.85 }));
    props.push(ball(10 * s, '#3c5c33', { at: [cx - 4, 38 * s, cz - 3], seg: 6 }));
  };
  /** Coconut palm: a tall, slightly leaning trunk and a crown of drooping fronds. */
  const palm = (x: number, y: number, k: number) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T, h = 58 + ((k * 0.618) % 1) * 18, lean = (((k * 0.37) % 1) - 0.5) * 0.5;
    const top: [number, number, number] = [cx + Math.sin(lean) * 8, h, cz + Math.cos(lean * 3) * 3];
    for (let i = 0; i < 4; i++) {
      const f = (i + 0.5) / 4;
      props.push(tube(2.3 - i * 0.2, 2.7 - i * 0.2, h / 4 + 1, i % 2 ? '#6b5a44' : '#5e4f3c', { at: [cx + (top[0] - cx) * f, (h / 4) * (i + 0.5), cz + (top[2] - cz) * f], seg: 6 }));
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + k, droop = 0.35 + (i % 3) * 0.12, len = 26;
      props.push(box(len, 1.4, 6, i % 2 ? '#3f6a2e' : '#4d7a34', {
        at: [top[0] + Math.cos(a) * Math.cos(droop) * len * 0.5, top[1] - Math.sin(droop) * len * 0.5, top[2] + Math.sin(a) * Math.cos(droop) * len * 0.5],
        rot: [0, -a, -droop],
      }));
    }
    for (let i = 0; i < 3; i++) props.push(ball(2.6, '#5a4024', { at: [top[0] + Math.cos(i * 2.1) * 3, top[1] - 3, top[2] + Math.sin(i * 2.1) * 3], seg: 5 }));
  };
  /** Baobab: a fat bottle trunk with stubby bare branches and a thin crown (dry-season north). */
  const baobab = (x: number, y: number, k: number) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T, s = 0.9 + ((k * 0.618) % 1) * 0.3;
    props.push(tube(8 * s, 12 * s, 34 * s, '#7a6650', { at: [cx, 17 * s, cz], seg: 9 }));
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + k * 0.7, out = 12 * s;
      props.push(tube(1.6, 3, 16 * s, '#6e5a46', { at: [cx + Math.cos(a) * 5, 38 * s, cz + Math.sin(a) * 5], rot: [Math.sin(a) * 0.9, 0, -Math.cos(a) * 0.9], seg: 5 }));
      props.push(ball(6 * s, i % 2 ? '#5d6a32' : '#6c7838', { at: [cx + Math.cos(a) * out, 44 * s, cz + Math.sin(a) * out], seg: 6, sy: 0.7 }));
    }
  };
  /** Mangrove: a dark crown held up on arching stilt roots, as along the creeks. */
  const mangrove = (x: number, y: number, k: number) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T, s = 0.85 + ((k * 0.618) % 1) * 0.3;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + k;
      props.push(tube(1, 1.4, 16, '#4a3a2a', { at: [cx + Math.cos(a) * 6, 7, cz + Math.sin(a) * 6], rot: [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], seg: 4 }));
    }
    props.push(tube(2.6, 3.2, 14, '#4a3a2a', { at: [cx, 18, cz], seg: 6 }));
    props.push(ball(15 * s, '#1f3a22', { at: [cx, 29 * s, cz], seg: 7, sy: 0.7 }));
    props.push(ball(10 * s, '#2a4a2c', { at: [cx + 5, 33 * s, cz - 4], seg: 6, sy: 0.75 }));
  };
  const leafy = { trees: tree, palms: palm, baobab, mangrove } as const;
  city.trees.forEach(([x, y], k) => {
    const cx = (x + 0.5) * T, cz = (y + 0.5) * T;
    if (theme.props in leafy) leafy[theme.props as keyof typeof leafy](x, y, k);
    else if (theme.props === 'barrels') {
      for (const [ox, oz] of [[-7, -6], [6, -4], [-1, 7]]) props.push(tube(7, 7, 18, k % 2 ? '#5a3a2a' : '#3a4a5a', { at: [cx + ox, 9, cz + oz], seg: 8 }));
    } else props.push(box(26, 22, 26, '#6b5236', { at: [cx, 11, cz] }), box(27, 3, 27, '#4f3c28', { at: [cx, 16, cz] }));
  });
  city.decor.palms.forEach(([x, y], k) => palm(x, y, k + 7));
  // Vehicles: the wrecks on the roads, as yellow danfo buses, kekes or plain cars
  const place = (parts: THREE.BufferGeometry[], x: number, z: number, ang: number) => {
    const g = merge(...parts);
    g.rotateY(-ang); g.translate(x, 0, z);
    props.push(g);
  };
  for (const c of layers.cars) {
    const col = new THREE.Color(); col.setStyle(c.color, THREE.SRGBColorSpace);
    const hsv = { h: 0, s: 0, l: 0 }; col.getHSL(hsv, THREE.SRGBColorSpace);
    const kind = hsv.h > 0.09 && hsv.h < 0.16 && hsv.s > 0.5 ? 'danfo' : hsv.h > 0.25 && hsv.h < 0.45 && hsv.s > 0.25 ? 'keke' : 'car';
    const b = c.burnt, paint = b ? '#2a221c' : c.color, dark = b ? '#100c0a' : '#1a2230', tyre = '#141414';
    const wheels = (xs: number[], zs: number[], r: number) => xs.flatMap((x) => zs.map((z) => tube(r, r, 3, tyre, { at: [x, r, z], rot: [Math.PI / 2, 0, 0], seg: 8 })));
    if (kind === 'danfo') {
      // The Lagos yellow minibus: boxy body, black bands, a long strip of windows, a sliding door
      place([
        box(42, 14, 18, paint, { at: [0, 12, 0] }), box(38, 3, 17, b ? '#1d1712' : '#c99a1c', { at: [-1, 20.5, 0] }),
        box(42.4, 1.8, 18.4, '#151515', { at: [0, 8, 0] }), box(42.4, 1.8, 18.4, '#151515', { at: [0, 12.5, 0] }),
        box(30, 5, 18.6, dark, { at: [-4, 16, 0] }), box(1, 6, 15, dark, { at: [21.2, 15.5, 0] }),
        box(10, 9, 18.7, b ? '#1a1410' : '#b8891a', { at: [6, 10, 0] }),
        ...(b ? [] : [box(1, 2.5, 3, '#f0e2b0', { at: [21.3, 9, -6], glow: 0.6 }), box(1, 2.5, 3, '#f0e2b0', { at: [21.3, 9, 6], glow: 0.6 })]),
        ...wheels([-13, 13], [-9, 9], 4),
      ], c.x, c.y, c.ang);
    } else if (kind === 'keke') {
      // Keke tricycle: small cab, canopy on posts, one wheel in front
      place([
        box(18, 9, 12, paint, { at: [-2, 8, 0] }), box(20, 1.6, 14, b ? '#1d1712' : '#d9a521', { at: [-1, 21, 0] }),
        tube(0.6, 0.6, 9, '#202020', { at: [7, 16.5, -6] }), tube(0.6, 0.6, 9, '#202020', { at: [7, 16.5, 6] }),
        tube(0.6, 0.6, 9, '#202020', { at: [-9, 16.5, -6] }), tube(0.6, 0.6, 9, '#202020', { at: [-9, 16.5, 6] }),
        tube(3, 3, 2, tyre, { at: [10, 3, 0], rot: [Math.PI / 2, 0, 0], seg: 8 }), ...wheels([-8], [-6.5, 6.5], 3),
      ], c.x, c.y, c.ang);
    } else {
      place([
        box(32, 8, 16, paint, { at: [0, 7, 0] }), box(16, 7, 14, dark, { at: [-2, 14, 0] }), box(14, 1.5, 13, paint, { at: [-2, 18, 0] }),
        ...wheels([-10, 10], [-8, 8], 3.5),
      ], c.x, c.y, c.ang);
    }
  }

  // Street life on the pavements next to buildings: kiosks, umbrella stalls and generators
  if (theme.stalls) {
    const AWNING = ['#b8442e', '#2f6a9a', '#3f8a4a', '#d08a2a', '#7a3a8a'];
    for (let y = 1; y < MH - 1; y++) for (let x = 1; x < MW - 1; x++) {
      if (tile(x, y) !== Tile.Ground || isRoad(x, y)) continue;
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => tile(x + dx, y + dy) === Tile.Building);
      const hash = ((x * 73856093) ^ (y * 19349663)) >>> 0;
      if (!nb || hash % 6 !== 0) continue;
      // Back against the building, facing the street
      const cx = (x + 0.5 + nb[0] * 0.18) * T, cz = (y + 0.5 + nb[1] * 0.18) * T, face = Math.atan2(-nb[1], -nb[0]), col = AWNING[hash % AWNING.length];
      const kind = (hash >> 4) % 3;
      if (kind === 0) {
        place([box(14, 16, 18, '#6b5a44', { at: [0, 8, 0] }), box(4, 1.5, 19, '#3a2e22', { at: [7, 9, 0] }), box(10, 1.5, 22, col, { at: [10, 18, 0], rot: [0, 0, -0.35] }),
          box(3, 4, 4, '#d9a521', { at: [8, 11.5, -5] }), box(3, 5, 3, '#c0392b', { at: [8, 12, 2] })], cx, cz, face);
      } else if (kind === 1) {
        place([tube(0.8, 0.8, 20, '#2a2a2a', { at: [4, 10, 0] }), tube(1, 15, 5, col, { at: [4, 21, 0], seg: 10 }),
          box(10, 7, 12, '#5a4632', { at: [4, 3.5, 0] }), box(3, 3, 3, '#e0c060', { at: [4, 8.5, -2] })], cx, cz, face);
      } else {
        place([box(10, 7, 8, '#c9a227', { at: [2, 3.5, 0] }), box(10.4, 1, 8.4, '#2a2a2a', { at: [2, 7, 0] }), tube(0.6, 0.6, 5, '#3a3a3a', { at: [-2, 9, 2] })], cx, cz, face);
      }
    }
  }

  // Boats on the water: white motor launches at the port, dugout canoes in the creeks
  for (const bt of city.decor.boats) {
    const x = bt.x * T, z = bt.y * T;
    if (theme.boats === 'canoe') {
      place([tube(5, 5, 50, '#5a4028', { at: [0, 2.5, 0], rot: [0, 0, Math.PI / 2], seg: 8 }), box(40, 2, 7, '#2e2014', { at: [0, 5.2, 0] }),
        box(2, 1, 12, '#4a3420', { at: [8, 5.5, 0] }), box(2, 1, 12, '#4a3420', { at: [-8, 5.5, 0] })], x, z, bt.rot);
    } else if (theme.boats === 'launch') {
      place([box(52, 7, 18, '#c9c4b6', { at: [0, 3.5, 0] }), box(16, 8, 13, '#3a6a9a', { at: [-4, 11, 0] }), box(16.4, 2, 13.4, '#d9d4c6', { at: [-4, 15.5, 0] })], x, z, bt.rot);
    }
  }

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
