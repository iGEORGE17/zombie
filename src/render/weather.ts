/** Stage weather: rain streaks (screen space) and drifting fog banks (world space). */
import { reducedMotion } from '../core/env';
import type { Game } from '../game/types';
import type { View } from './renderer';

type Ctx = CanvasRenderingContext2D;

/** Slanted streaks falling across the screen; a handful of static ones under reduced motion. */
export function drawRain(ctx: Ctx, g: Game, view: View) {
  const n = reducedMotion ? 40 : Math.round((view.w * view.h) / 9000), t = g.t;
  ctx.strokeStyle = 'rgba(190,210,235,.22)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    // Each drop has a fixed lane and phase; the fall wraps around the screen.
    const lane = (i * 97.13) % 1, ph = (i * 0.618) % 1;
    const fall = reducedMotion ? ph : (ph + t * (1.6 + (i % 5) * 0.12)) % 1;
    const x = lane * (view.w + 80) - 40 + fall * 60, y = fall * (view.h + 40) - 20;
    ctx.moveTo(x, y); ctx.lineTo(x - 5, y - 16);
  }
  ctx.stroke();
}

/** Soft banks of fog drifting across the island (world transform set by the caller). */
export function drawFog(ctx: Ctx, g: Game, view: View, density: number) {
  const { cam } = g, ww = view.w / cam.z, wh = view.h / cam.z, t = reducedMotion ? 0 : g.t;
  const cell = 340;
  const x0 = Math.floor((cam.x - cell) / cell), y0 = Math.floor((cam.y - cell) / cell);
  for (let gy = y0; gy <= y0 + Math.ceil(wh / cell) + 2; gy++)
    for (let gx = x0; gx <= x0 + Math.ceil(ww / cell) + 2; gx++) {
      const s = Math.sin(gx * 12.9898 + gy * 78.233) * 43758.5453, rnd = s - Math.floor(s);
      const x = gx * cell + rnd * cell + t * 9, y = gy * cell + ((rnd * 7) % 1) * cell + Math.sin(t * 0.2 + rnd * 6) * 20;
      const r = cell * (0.55 + rnd * 0.4);
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(150,145,170,${0.13 * density})`);
      gr.addColorStop(1, 'rgba(150,145,170,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
}
