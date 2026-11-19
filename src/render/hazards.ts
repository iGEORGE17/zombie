/** Ground hazards (acid clouds, fire pools) and molotovs in flight. */
import { reducedMotion } from '../core/env';
import { hazardRadius } from '../game/hazards';
import type { Bullet, Hazard } from '../game/types';

type Ctx = CanvasRenderingContext2D;

/** Under the characters: the pool itself (acid) or the scorch mark (fire). */
export function drawHazardGround(ctx: Ctx, h: Hazard, t: number) {
  const r = hazardRadius(h), fade = Math.min(1, h.life / 0.6);
  if (h.kind === 'acid') {
    const gr = ctx.createRadialGradient(h.x, h.y, r * 0.2, h.x, h.y, r);
    gr.addColorStop(0, `rgba(150,205,60,${0.42 * fade})`);
    gr.addColorStop(0.75, `rgba(120,180,40,${0.3 * fade})`);
    gr.addColorStop(1, 'rgba(120,180,40,0)');
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, 7); ctx.fill();
    // Bubbles rising and popping
    for (let k = 0; k < 9; k++) {
      const ph = reducedMotion ? 0.5 : (t * (0.8 + (k % 3) * 0.3) + k * 0.37 + h.seed) % 1;
      const a = k * 2.4 + h.seed, d = r * (0.15 + ((k * 0.13 + h.seed * 0.01) % 0.7));
      ctx.fillStyle = `rgba(210,240,120,${(1 - ph) * 0.55 * fade})`;
      ctx.beginPath(); ctx.arc(h.x + Math.cos(a) * d, h.y + Math.sin(a) * d, 1.5 + ph * 3, 0, 7); ctx.fill();
    }
  } else {
    ctx.fillStyle = `rgba(20,12,8,${0.55 * fade})`;
    ctx.beginPath(); ctx.arc(h.x, h.y, r * 0.95, 0, 7); ctx.fill();
  }
}

/** Over the darkness: flames licking across a fire pool. */
export function drawHazardGlow(ctx: Ctx, h: Hazard, t: number) {
  if (h.kind !== 'fire') return;
  const r = hazardRadius(h), fade = Math.min(1, h.life / 0.6);
  for (let k = 0; k < 22; k++) {
    const ph = t * (5 + (k % 4)) + h.seed + k * 1.9, s = reducedMotion ? 0.6 : (Math.sin(ph) + 1) / 2;
    const a = k * 2.39 + h.seed, d = r * 0.8 * Math.sqrt(((k * 0.618) % 1));
    const x = h.x + Math.cos(a) * d, y = h.y + Math.sin(a) * d - s * 4;
    ctx.fillStyle = k % 3 === 0 ? `rgba(255,235,150,${(0.25 + s * 0.3) * fade})` : `rgba(255,110,30,${(0.2 + s * 0.25) * fade})`;
    ctx.beginPath(); ctx.ellipse(x, y, 1.4 + s * 1.8, 2.4 + s * 3.4, 0, 0, 7); ctx.fill();
  }
}

/** A molotov mid-arc: landing ring on the ground and the spinning bottle up in the air. */
export function drawLob(ctx: Ctx, b: Bullet, t: number) {
  const L = b.lob;
  if (!L) return;
  const k = Math.min(1, 1 - b.life / L.T), hgt = Math.sin(Math.PI * k) * 46;
  if (b.grenade) {
    // Player grenade: a small dark-green sphere arcing over, with a faint yellow landing marker.
    ctx.strokeStyle = `rgba(255,210,122,${0.25 + k * 0.35})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(L.tx, L.ty, 18 + (1 - k) * 12, 0, 7); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(b.x, b.y, 4, 2.5, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#3c4a2a'; ctx.beginPath(); ctx.arc(b.x, b.y - hgt, 4.5, 0, 7); ctx.fill();
    ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(b.x + 1.5, b.y - hgt - 1.5, 1.2, 0, 7); ctx.fill();
    return;
  }
  // Where it will land: a shrinking warning ring
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = `rgba(255,110,60,${0.5 + k * 0.4})`; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(L.tx, L.ty, 58 * (1.15 - k * 0.3), 0, 7); ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = `rgba(255,90,40,${0.08 + k * 0.12})`;
  ctx.beginPath(); ctx.arc(L.tx, L.ty, 58 * (1.15 - k * 0.3), 0, 7); ctx.fill();
  // Shadow under the bottle, and the bottle itself, higher mid-flight
  ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(b.x, b.y, 4, 2.5, 0, 0, 7); ctx.fill();
  ctx.save(); ctx.translate(b.x, b.y - hgt); ctx.rotate(reducedMotion ? 0.6 : t * 14);
  ctx.fillStyle = '#4c7a55'; ctx.fillRect(-2.5, -6, 5, 10);
  ctx.fillStyle = '#ffb347'; ctx.beginPath(); ctx.arc(0, -7, 3, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff1b8'; ctx.beginPath(); ctx.arc(0, -7, 1.4, 0, 7); ctx.fill();
  ctx.restore();
}
