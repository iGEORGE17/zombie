import { HAZARD, isBoss, isZombie } from '../config';
import { range } from '../core/rng';
import { damageEnemy, hurtPlayer } from './combat';
import { flash } from './fx';
import type { Game, Hazard } from './types';

const MAX_HAZARDS = 24;

/** `hurtsPlayer: false` for the player's own flamer pools, which only burn zombies. */
export function addHazard(g: Game, kind: Hazard['kind'], x: number, y: number, r = HAZARD[kind].radius, hurtsPlayer = true) {
  if (g.hazards.length >= MAX_HAZARDS) g.hazards.shift();
  const life = hurtsPlayer ? HAZARD[kind].life : HAZARD[kind].life * 0.5;
  g.hazards.push({ kind, x, y, r, life, max: life, seed: range(g.fxRng, 0, 100), hurtsPlayer });
  if (kind === 'fire') flash(g, x, y, r * 2.4, 0.35, '255,150,60');
}

/** Pools shrink away at the end of their life. */
export const hazardRadius = (h: Hazard) => h.r * Math.min(1, h.life / 0.6, (h.max - h.life) / 0.15 + 0.4);

/**
 * Damage ticks every HAZARD.tick seconds: the player takes damage and infection while inside;
 * fire also burns non-boss zombies (pushing them out of the flames).
 */
export function updateHazards(g: Game, dt: number) {
  for (const h of g.hazards) h.life -= dt;
  g.hazards = g.hazards.filter((h) => h.life > 0);
  g.hazardT -= dt;
  if (g.hazardT > 0) return;
  g.hazardT = HAZARD.tick;

  const p = g.p;
  let inside = false;
  for (const h of g.hazards) {
    const r = hazardRadius(h), cfg = HAZARD[h.kind];
    if (h.hurtsPlayer && Math.hypot(p.x - h.x, p.y - h.y) < r + p.r * 0.5) {
      inside = true;
      hurtPlayer(g, cfg.dps * HAZARD.tick, cfg.ips * HAZARD.tick, true);
    }
    if (cfg.zombieDps > 0) {
      for (const e of g.enemies) {
        if (e.dead || !isZombie(e.kind) || isBoss(e.kind)) continue;
        if (Math.hypot(e.x - h.x, e.y - h.y) < r + e.r * 0.5) damageEnemy(g, e, cfg.zombieDps * HAZARD.tick, Math.atan2(e.y - h.y, e.x - h.x));
      }
    }
  }
  // One hurt cue as you step in, not one per tick.
  if (inside && !p.inHazard) g.events.push({ type: 'hurt', dmg: 0, inf: 0 });
  p.inHazard = inside;
}
