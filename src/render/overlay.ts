import { clamp, toMetres } from '../core/math';
import { reducedMotion } from '../core/env';
import { worldToScreen } from '../game/camera';
import type { Game } from '../game/types';
import type { View } from './renderer';

type Ctx = CanvasRenderingContext2D;

/** Red edge vignette of `a` opacity (screen space). */
function edges(ctx: Ctx, view: View, rgb: string, a: number, inner = 0.35) {
  if (a <= 0.01) return;
  const { w, h } = view, r = Math.hypot(w, h) / 2;
  const grad = ctx.createRadialGradient(w / 2, h / 2, r * inner, w / 2, h / 2, r);
  grad.addColorStop(0, `rgba(${rgb},0)`);
  grad.addColorStop(1, `rgba(${rgb},${a})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

/** Damage flash, low-health pulse and the infection creeping in from the edges. */
export function drawScreenFx(ctx: Ctx, g: Game, view: View) {
  const p = g.p;
  if (p.hurt > 0) edges(ctx, view, '200,30,25', p.hurt * 1.7, 0.25);
  if (p.hp < 35 && p.hp > 0) {
    const beat = reducedMotion ? 0.5 : (Math.sin(g.t * (5 + (35 - p.hp) * 0.15)) + 1) / 2;
    edges(ctx, view, '150,10,10', (0.25 + beat * 0.25) * (1 - p.hp / 35) + 0.15, 0.3);
  }
  if (p.inf > 60) {
    const k = (p.inf - 60) / 40, wob = reducedMotion ? 0 : Math.sin(g.t * 2.2) * 0.05;
    edges(ctx, view, '60,110,30', Math.min(0.7, k * 0.6 + wob), 0.25);
  }
}

/** Edge-of-screen arrow + distance pointing at the search zone when it is off screen. */
export function drawZoneArrow(ctx: Ctx, g: Game, view: View, px: number, py: number) {
  const z = g.zone;
  if (!z) return;
  const { w: vw, h: vh } = view, m = 60;
  const { x: zx, y: zy } = worldToScreen(g.cam, z.x, z.y);
  if (zx >= 0 && zy >= 0 && zx <= vw && zy <= vh) return;

  const a = Math.atan2(zy - py, zx - px);
  const reach = Math.min(Math.abs((vw / 2 - m) / Math.cos(a)), Math.abs((vh / 2 - m - 40) / Math.sin(a)));
  // Keep clear of the objective + hint panel along the bottom edge.
  const bottom = Math.min(vh - m, vh - 140);
  // Portrait phones stack the score and objective down the top-left; keep the arrow below them.
  const top = vh > vw ? Math.min(190, vh / 3) : m;
  const cx = clamp(px + Math.cos(a) * reach, m, vw - m), cy = clamp(py + Math.sin(a) * reach, top, Math.max(top, bottom));

  ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
  ctx.fillStyle = '#ffb547';
  ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-4, 0); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#ffb547'; ctx.font = '600 11px "IBM Plex Mono",monospace'; ctx.textAlign = 'center';
  ctx.fillText(`${toMetres(Math.hypot(z.x - g.p.x, z.y - g.p.y))} m`, cx - Math.cos(a) * 26, cy - Math.sin(a) * 26 + 4);
}
