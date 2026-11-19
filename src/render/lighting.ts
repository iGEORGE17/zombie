/**
 * Night lighting. A half-resolution buffer is filled with darkness, then every light source punches a
 * soft hole in it (destination-out). The buffer is laid over the world, and a few lights also add a
 * coloured glow on top ('lighter'). Cheap enough for mobile: ~30 radial gradients a frame.
 */
import { reducedMotion } from '../core/env';
import type { Game } from '../game/types';
import type { LevelLight } from '../world/bake';
import type { View } from './renderer';

const SCALE = 0.5;
let buf: HTMLCanvasElement | null = null;
let lctx: CanvasRenderingContext2D | null = null;

type Ctx = CanvasRenderingContext2D;

function punch(l: Ctx, x: number, y: number, r: number, a: number, inner = 0.15) {
  if (a <= 0.01 || r <= 1) return;
  const gr = l.createRadialGradient(x, y, r * inner, x, y, r);
  gr.addColorStop(0, `rgba(0,0,0,${a})`);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  l.fillStyle = gr;
  l.beginPath(); l.arc(x, y, r, 0, 7); l.fill();
}

/** Flashlight: stacked wedges of decreasing width give the cone a soft edge. */
function cone(l: Ctx, x: number, y: number, ang: number, len: number) {
  for (const [half, a] of [[0.62, 0.3], [0.46, 0.32], [0.3, 0.34]] as const) {
    const gr = l.createRadialGradient(x, y, 10, x, y, len);
    gr.addColorStop(0, `rgba(0,0,0,${a})`);
    gr.addColorStop(0.6, `rgba(0,0,0,${a * 0.7})`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    l.fillStyle = gr;
    l.beginPath(); l.moveTo(x, y); l.arc(x, y, len, ang - half, ang + half); l.closePath(); l.fill();
  }
}

/** 0..1 brightness of a baked light this frame (fires flicker, broken lamps stutter). */
export function lightLevel(L: LevelLight, t: number) {
  if (reducedMotion) return L.kind === 'fire' ? 0.85 : L.broken ? 0.5 : 1;
  if (L.kind === 'fire') return 0.78 + Math.sin(t * 11 + L.seed) * 0.1 + Math.sin(t * 23 + L.seed * 3) * 0.08;
  if (L.broken) {
    const s = Math.sin(t * 3.1 + L.seed) + Math.sin(t * 17 + L.seed * 2);
    return s > 1.2 ? 0.1 : 0.85;
  }
  return 1;
}

export interface LightingOpts { shakeX: number; shakeY: number; attract: boolean; darkness?: number }

export function drawLighting(ctx: Ctx, g: Game, view: View, o: LightingOpts) {
  const W = Math.max(1, Math.ceil(view.w * SCALE)), H = Math.max(1, Math.ceil(view.h * SCALE));
  if (!buf) { buf = document.createElement('canvas'); lctx = buf.getContext('2d'); }
  if (!lctx) return;
  if (buf.width !== W || buf.height !== H) { buf.width = W; buf.height = H; }
  const l = lctx, { cam } = g, z = cam.z * SCALE, p = g.p, inf = Math.min(1, p.inf / 100);

  // Darkness: blue-black, sickening to green as the infection climbs.
  l.setTransform(1, 0, 0, 1, 0, 0);
  l.globalCompositeOperation = 'source-over';
  l.clearRect(0, 0, W, H);
  const fog = g.stage.theme.fog ?? 0;
  const dr = 5 + inf * 8 + fog * 6, dg = 8 + inf * 22 + fog * 4, db = 16 - inf * 6 + fog * 8;
  const dark = o.darkness ?? Math.min(0.92, (o.attract ? 0.42 : 0.74) + fog * 0.12);
  l.fillStyle = `rgba(${dr | 0},${dg | 0},${db | 0},${dark})`;
  l.fillRect(0, 0, W, H);

  l.globalCompositeOperation = 'destination-out';
  l.setTransform(z, 0, 0, z, (-cam.x + o.shakeX) * z, (-cam.y + o.shakeY) * z);
  const x0 = cam.x - 200, y0 = cam.y - 200, x1 = cam.x + view.w / cam.z + 200, y1 = cam.y + view.h / cam.z + 200;
  const inView = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;

  if (!o.attract) {
    punch(l, p.x, p.y, 210 * (1 - fog * 0.3), 0.92, 0.3);
    cone(l, p.x, p.y, p.ang, 470 * (1 - fog * 0.35));
  }
  for (const L of g.level.layers?.lights ?? []) {
    if (!inView(L.x, L.y)) continue;
    punch(l, L.x, L.y, L.r, 0.82 * lightLevel(L, g.t), 0.1);
  }
  for (const f of g.flashes) if (inView(f.x, f.y)) punch(l, f.x, f.y, f.r, 0.95 * (f.life / f.max));
  for (const h of g.hazards) {
    if (!inView(h.x, h.y)) continue;
    const k = Math.min(1, h.life / 0.6);
    if (h.kind === 'fire') punch(l, h.x, h.y, h.r * 2.6, 0.85 * k * (0.9 + Math.sin(g.t * 13 + h.seed) * 0.1), 0.1);
    else punch(l, h.x, h.y, h.r * 1.2, 0.35 * k, 0.2);
  }
  for (const it of g.items) {
    if (!inView(it.x, it.y)) continue;
    if (it.type === 'piece' || it.type === 'goal') punch(l, it.x, it.y, 110, 0.75);
    else punch(l, it.x, it.y, 40, 0.5);
  }
  for (const b of g.bullets) if (inView(b.x, b.y)) punch(l, b.x, b.y, b.acid ? 42 : 34, b.acid ? 0.5 : 0.35);
  if (g.zone && inView(g.zone.x, g.zone.y)) punch(l, g.zone.x, g.zone.y, g.zone.r * 0.6, 0.18, 0.4);

  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(buf, 0, 0, W, H, 0, 0, view.w, view.h);
  ctx.restore();
}

/** Coloured glow on top of the lit scene (world transform must be set by the caller). */
export function drawGlow(ctx: Ctx, g: Game, view: View) {
  const { cam } = g, x0 = cam.x - 200, y0 = cam.y - 200, x1 = cam.x + view.w / cam.z + 200, y1 = cam.y + view.h / cam.z + 200;
  const inView = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const glow = (x: number, y: number, r: number, rgb: string, a: number) => {
    if (a <= 0.005) return;
    const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${rgb},${a})`);
    gr.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = gr;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
  };
  for (const L of g.level.layers?.lights ?? []) {
    if (!inView(L.x, L.y)) continue;
    const k = lightLevel(L, g.t);
    glow(L.x, L.y, L.r * 0.8, L.rgb, (L.kind === 'fire' ? 0.2 : 0.09) * k);
    if (L.kind === 'fire') drawFlames(ctx, L.x, L.y, g.t, L.seed);
  }
  for (const f of g.flashes) if (inView(f.x, f.y)) glow(f.x, f.y, f.r * 0.7, f.rgb, 0.35 * (f.life / f.max));
  for (const h of g.hazards) {
    if (!inView(h.x, h.y)) continue;
    const k = Math.min(1, h.life / 0.6);
    glow(h.x, h.y, h.r * 1.8, h.kind === 'fire' ? '255,120,40' : '150,220,60', (h.kind === 'fire' ? 0.22 : 0.08) * k);
  }
  ctx.restore();
}

/** Licking flame blobs over a burning wreck. */
function drawFlames(ctx: Ctx, x: number, y: number, t: number, seed: number) {
  for (let k = 0; k < 9; k++) {
    const ph = t * (4 + k * 0.7) + seed + k * 1.7, s = reducedMotion ? 0.6 : (Math.sin(ph) + 1) / 2;
    const fx = x + Math.sin(seed + k * 2.1) * 10, fy = y + Math.cos(seed + k * 1.3) * 5 - s * 6;
    ctx.fillStyle = k % 3 === 0 ? `rgba(255,230,140,${0.18 + s * 0.2})` : `rgba(255,110,30,${0.14 + s * 0.18})`;
    ctx.beginPath(); ctx.ellipse(fx, fy, 1.5 + s * 2.2, 2.5 + s * 3.5, 0, 0, 7); ctx.fill();
  }
}
