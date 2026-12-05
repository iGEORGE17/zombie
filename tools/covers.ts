/**
 * Store cover art rendered with the real game renderer: a staged firefight on a city crossroads.
 * Open /tools/covers.html?z=1.6 in the dev server at the target size (see capture-media.mjs).
 * Only the game title may appear as text (CrazyGames cover rules).
 */
import '@fontsource/saira-stencil-one/latin-400.css';
import { DIFFICULTY, T } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { mkEnemy } from '../src/game/enemies';
import { addCorpse, ejectCasing, flash, splat } from '../src/game/fx';
import { newGame } from '../src/game/state';
import type { Enemy } from '../src/game/types';
import { render } from '../src/render/renderer';
import { Renderer3D, webglAvailable } from '../src/render3d/renderer3d';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

const q = new URLSearchParams(location.search);
const w = innerWidth, h = innerHeight, dpr = devicePixelRatio || 1;
const z = Number(q.get('z') ?? 2.6);
const aspect = w / h > 1.2 ? 'land' : w / h < 0.85 ? 'tall' : 'square';
document.body.className = aspect;

const canvas = document.getElementById('cv') as HTMLCanvasElement;
canvas.width = w * dpr; canvas.height = h * dpr;
const mini = document.createElement('canvas').getContext('2d')!;

const rng = mulberry32(7);
const g = newGame(makeLevel(STAGES[0]), { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY.standard, rng, fxRng: mulberry32(11) });

/**
 * One focal point: the survivor on a crossroads at tile (37, 28), lit by their own muzzle flash, with the
 * horde closing in from every side (as the pack AI does in play). The title owns the left third on
 * landscape and the top third on portrait/square, so the camera puts the survivor in the open space.
 */
g.p.x = 37 * T; g.p.y = 28 * T;
const at = { land: [0.64, 0.53], tall: [0.5, 0.66], square: [0.55, 0.64] }[aspect];
const focus = { x: g.p.x - (at[0] - 0.5) * (w / z), y: g.p.y - (at[1] - 0.5) * (h / z) };
// Narrow frames pull the ring in so nobody is cut off.
const k = aspect === 'land' ? 1 : 0.78;
g.p.inf = 30;
g.zone = null;
g.t = 1.2;

const mk = (kind: Enemy['kind'], dx: number, dy: number) => {
  const e = mkEnemy(rng, DIFFICULTY.standard, kind, g.p.x + dx * k * T, g.p.y + dy * k * T);
  e.ang = Math.atan2(-dy, -dx) + (rng() - 0.5) * 0.3; // all of them reaching for you
  e.wob = rng() * 6;
  return e;
};
// The runner in front is crouched to pounce (red ring): that's who you're shooting.
const pouncer = mk('runner', 2.1, 0.35);
pouncer.windup = 0.22;
g.enemies = [
  pouncer,
  mk('brute', 2.9, -1.45), mk('walker', 2.5, 1.55), mk('walker', 0.9, 2.3), mk('walker', -1.4, 2.0),
  mk('walker', -2.3, 0.3), mk('runner', -1.7, -1.7), mk('walker', 0.15, -2.35), mk('walker', 1.5, -2.35),
];
// Wide frames have room for a spitter and a second rank of walkers further out.
const spit = aspect === 'land' ? mk('spitter', 4.1, 0.7) : null;
if (spit) g.enemies.push(spit, mk('walker', 4.0, -2.6), mk('walker', 4.6, 2.2));
const hit = g.enemies[0];
g.p.ang = Math.atan2(hit.y - g.p.y, hit.x - g.p.x);

// Rounds in flight, a muzzle flash, hit sparks, an acid glob from the spitter and blood on the asphalt.
for (const f of [0.45, 0.72]) {
  g.bullets.push({ x: g.p.x + (hit.x - g.p.x) * f, y: g.p.y + (hit.y - g.p.y) * f, vx: Math.cos(g.p.ang) * 760, vy: Math.sin(g.p.ang) * 760, life: 1, dmg: 0, from: 'player' });
}
if (spit) {
  const sa = Math.atan2(g.p.y - spit.y, g.p.x - spit.x);
  g.bullets.push({ x: spit.x + Math.cos(sa) * 30, y: spit.y + Math.sin(sa) * 30, vx: Math.cos(sa) * 230, vy: Math.sin(sa) * 230, life: 1, dmg: 0, inf: 0, acid: true, from: 'enemy' });
}
for (let i = 0; i < 12; i++) {
  const a = rng() * 6.28, d = 4 + rng() * 10;
  g.fx.push({ x: hit.x + Math.cos(a) * d, y: hit.y + Math.sin(a) * d, vx: 0, vy: 0, life: 0.3, max: 0.5, c: '#8fb04a', s: 1.6 + rng() * 1.8 });
}
g.decals = [];
// Aftermath: bodies with splats, spent brass, muzzle flash and its light, twin-shot firepower.
g.p.power = 2;
g.p.flash = 0.05;
flash(g, g.p.x + Math.cos(g.p.ang) * 30, g.p.y + Math.sin(g.p.ang) * 30, 230, 0.07);
for (const [dx, dy] of aspect === 'land' ? [[1.3, 1.1], [-1.2, -1.0], [3.3, -0.2]] : [[-1.2, -1.0]]) {
  const body = mk('walker', dx, dy);
  const a = Math.atan2(dy, dx);
  addCorpse(g, body, a);
  splat(g, body.x, body.y, a, true, body.r);
}
for (const c of g.corpses) { c.vx = c.vy = 0; }
for (let i = 0; i < 6; i++) {
  ejectCasing(g, g.p.x, g.p.y, g.p.ang);
  const c = g.casings[g.casings.length - 1];
  c.x += c.vx * 0.06 * (1 + i * 0.25); c.y += c.vy * 0.06 * (1 + i * 0.25); c.vx = c.vy = 0;
}
// A yellow danfo bus abandoned on the street beside you: it's Lagos (3D renderer only; 2D paints its own wrecks).
g.level.layers?.cars.push({ x: g.p.x - 3.1 * T * k, y: g.p.y - 0.55 * T, ang: 0.12, color: '#d9a521', burnt: false });
// A suppressant vial glowing at your feet.
g.items = [{ type: 'vial', x: g.p.x - 0.9 * T, y: g.p.y + 0.9 * T }];

// The 3D renderer unless asked for the flat original (?r=2d) or WebGL is missing.
const gl = document.getElementById('gl') as HTMLCanvasElement;
const r3d = q.get('r') !== '2d' && webglAvailable() ? new Renderer3D(gl, 'high', () => {}) : null;
if (r3d) { r3d.auto = false; r3d.still = true; } else gl.hidden = true;

document.fonts.ready.then(() => {
  const view = { w, h, dpr, z, focus, darkness: 0.4 };
  if (r3d) r3d.render(g, view, canvas.getContext('2d')!, mini);
  else render(canvas.getContext('2d')!, mini, g, view);
  document.body.dataset.ready = '1';
});
