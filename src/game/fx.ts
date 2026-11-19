import { TAU, isZombie } from '../config';
import { reducedMotion } from '../core/env';
import { range } from '../core/rng';
import type { Enemy, Game } from './types';

/** Caps so long runs never grow the effect lists without bound. */
const MAX = { fx: 500, decals: 220, corpses: 70, casings: 90, flashes: 24 };

export function burst(g: Game, x: number, y: number, c: string, n: number, speed = 120, size = 1) {
  if (g.fx.length > MAX.fx) return;
  for (let i = 0; i < n; i++) {
    const a = range(g.fxRng, 0, TAU), v = range(g.fxRng, 0.3, 1) * speed;
    g.fx.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: range(g.fxRng, 0.25, 0.5), max: 0.5, c, s: range(g.fxRng, 1.5, 3) * size });
  }
}

/** Particles thrown mostly along `a` (impact spray). */
export function spray(g: Game, x: number, y: number, a: number, c: string, n: number, speed = 220, cone = 0.7) {
  if (g.fx.length > MAX.fx) return;
  for (let i = 0; i < n; i++) {
    const d = a + range(g.fxRng, -cone, cone), v = range(g.fxRng, 0.35, 1) * speed;
    g.fx.push({ x, y, vx: Math.cos(d) * v, vy: Math.sin(d) * v, life: range(g.fxRng, 0.2, 0.45), max: 0.45, c, s: range(g.fxRng, 1.2, 2.6) });
  }
}

export function flash(g: Game, x: number, y: number, r: number, life: number, rgb = '255,200,120') {
  if (g.flashes.length >= MAX.flashes) g.flashes.shift();
  g.flashes.push({ x, y, r, life, max: life, rgb });
}

const splatColor = (zombie: boolean, a: number) => (zombie ? `rgba(78,104,40,${a})` : `rgba(116,26,22,${a})`);

/** Stylised splat on the ground, thrown along the hit direction `a`. */
export function splat(g: Game, x: number, y: number, a: number, zombie: boolean, size: number) {
  const r = g.fxRng;
  if (g.decals.length > MAX.decals) g.decals.splice(0, g.decals.length - MAX.decals);
  g.decals.push({ x, y, r: size * range(r, 0.8, 1.1), c: splatColor(zombie, 0.5), ang: a, stretch: range(r, 1.2, 1.8) });
  for (let k = 0; k < 4; k++) {
    const d = range(r, size * 0.8, size * 2.6), s = a + range(r, -0.45, 0.45);
    g.decals.push({ x: x + Math.cos(s) * d, y: y + Math.sin(s) * d, r: range(r, 1.5, size * 0.3), c: splatColor(zombie, 0.55) });
  }
}

export function ejectCasing(g: Game, x: number, y: number, ang: number) {
  if (g.casings.length >= MAX.casings) g.casings.shift();
  const r = g.fxRng, a = ang + Math.PI / 2 + range(r, -0.4, 0.4), v = range(r, 70, 120);
  g.casings.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: range(r, 0, TAU), vr: range(r, -18, 18), life: 2.4 });
}

/** Leave a body behind; it slides with the killing blow, then fades. */
export function addCorpse(g: Game, e: Enemy, a: number) {
  if (g.corpses.length >= MAX.corpses) g.corpses.shift();
  const push = isZombie(e.kind) ? 150 : 110, boss = e.kind === 'kane' || e.kind === 'abomination';
  g.corpses.push({
    kind: e.kind, x: e.x, y: e.y, r: e.r, ang: a + range(g.fxRng, -0.5, 0.5), tint: e.tint,
    vx: boss ? 0 : Math.cos(a) * push, vy: boss ? 0 : Math.sin(a) * push,
    life: boss ? 30 : 6, max: boss ? 30 : 6,
  });
}

export function shake(g: Game, amount: number, cap = 8) {
  if (!reducedMotion) g.shake = Math.min(cap, g.shake + amount);
}

export function updateFx(g: Game, dt: number) {
  // Damping as a function of dt (0.9 per 60 Hz frame) so particles look the same at 60/144/165 Hz.
  const damp = Math.pow(0.9, dt * 60), slow = Math.pow(0.82, dt * 60);
  for (const f of g.fx) {
    f.life -= dt; f.x += f.vx * dt; f.y += f.vy * dt; f.vx *= damp; f.vy *= damp;
  }
  g.fx = g.fx.filter((f) => f.life > 0);
  for (const u of g.popups) { u.life -= dt; u.y -= (u.big ? 18 : 28) * dt; }
  g.popups = g.popups.filter((u) => u.life > 0);

  for (const c of g.corpses) {
    c.life -= dt;
    const nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
    if (!g.world.solidPx(nx, ny)) { c.x = nx; c.y = ny; } else c.vx = c.vy = 0;
    c.vx *= slow; c.vy *= slow;
  }
  g.corpses = g.corpses.filter((c) => c.life > 0);

  for (const k of g.casings) {
    k.life -= dt;
    if (Math.abs(k.vx) + Math.abs(k.vy) > 2) {
      k.x += k.vx * dt; k.y += k.vy * dt; k.rot += k.vr * dt;
      k.vx *= slow; k.vy *= slow; k.vr *= slow;
    }
  }
  g.casings = g.casings.filter((k) => k.life > 0);

  for (const gh of g.ghosts) gh.life -= dt;
  g.ghosts = g.ghosts.filter((gh) => gh.life > 0);
  for (const f of g.flashes) f.life -= dt;
  g.flashes = g.flashes.filter((f) => f.life > 0);

  g.p.flash = Math.max(0, g.p.flash - dt);
  for (const e of g.enemies) e.flash = Math.max(0, e.flash - dt);
  const kick = Math.pow(0.0001, dt); // recoil kick decays to 10 % in 0.25 s
  g.cam.kx *= kick; g.cam.ky *= kick;
  g.shake = Math.max(0, g.shake - dt * 20);
}
