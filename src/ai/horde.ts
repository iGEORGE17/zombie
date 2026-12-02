import { HORDE, SPITTER, isBoss, isZombie } from '../config';
import { clamp } from '../core/math';
import type { Ctx, Steer } from '../game/enemies';
import type { Enemy, Game } from '../game/types';
import { leadPoint } from './crew';

/**
 * Zombie pack instincts. They're still mindless, but they move like a pack: they come at you from every
 * open side instead of queueing in a line, spread over both routes round a corner, and runners pounce.
 * Damage and health are unchanged; this only changes where they go. Nothing here draws from the run RNG.
 */

/** ±1 from the spawn seed: the way this zombie goes round things when nothing else decides. */
export const sideOf = (wob: number) => (Math.floor(wob * 13) % 2 ? 1 : -1);

/** Shortest signed difference between two angles, in (-π, π]. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Would a step along `ang` put this enemy into a wall? */
const blocked = (g: Game, e: Enemy, ang: number) =>
  g.world.hits(e.x + Math.cos(ang) * (e.r + 10), e.y + Math.sin(ang) * (e.r + 10), e.r);

/** Pack members that count for surrounding: ordinary infected, not bosses. */
const packmate = (o: Enemy) => !o.dead && isZombie(o.kind) && !isBoss(o.kind);

/**
 * Heading for a zombie that can see you. Straight at you, unless packmates are already lined up between
 * you and it: then it swings out round them, toward whichever side the pack is thinner, so the horde
 * closes in from all round. The swing fades out up close so they always finish the approach.
 */
export function surround(g: Game, e: Enemy, { dx, dy, d }: Ctx): number {
  const toP = Math.atan2(dy, dx);
  const ramp = clamp((d - HORDE.surroundNear) / HORDE.surroundRamp, 0, 1);
  if (ramp <= 0) return toP;
  const p = g.p, be = Math.atan2(e.y - p.y, e.x - p.x);
  let n = 0, lean = 0;
  for (const o of g.enemies) {
    if (o === e || !packmate(o)) continue;
    const ox = o.x - p.x, oy = o.y - p.y;
    if (ox * ox + oy * oy >= d * d) continue; // only the ones ahead of it
    const off = wrap(Math.atan2(oy, ox) - be);
    if (Math.abs(off) > HORDE.surroundCone) continue;
    n++; lean += off;
  }
  if (n === 0) return toP;
  // Packmates bunched on one side: go round the other. Dead ahead: keep its own side (from the seed).
  // A positive swing carries it round you toward lower bearings, i.e. away from packmates at a positive offset.
  if (Math.abs(lean) > 0.04 * n) e.side = lean > 0 ? 1 : -1;
  const ang = toP + e.side * Math.min(HORDE.surroundMax, HORDE.surroundPer * n) * ramp;
  return blocked(g, e, ang) ? toP : ang;
}

/**
 * Runner pounce: plant and crouch for a beat (the tell), then leap along a heading locked at the end of
 * the crouch, led a little toward where you're walking. Sidestep or dash during the crouch and it sails past.
 * Returns the steer while the pounce owns this frame, or null to chase as normal.
 */
export function pounce(g: Game, e: Enemy, { dx, dy, d, see, dt }: Ctx): Steer | null {
  if (!g.diff.aiPounce) return null;
  e.chargeCd -= dt;
  if (e.windup > 0) {
    e.windup -= dt;
    e.ang = Math.atan2(dy, dx);
    if (e.windup <= 0) {
      const q = leadPoint(g, e, e.sp * HORDE.pounceSpeed, g.diff.aiLead * HORDE.pounceLead);
      e.lockAng = Math.atan2(q.y - e.y, q.x - e.x);
      e.charge = HORDE.pounceTime;
    }
    return { ang: null, sp: 0 };
  }
  if (e.charge > 0) {
    e.charge -= dt;
    return { ang: e.lockAng, sp: e.sp * HORDE.pounceSpeed };
  }
  if (e.chargeCd <= 0 && see && d > HORDE.pounceMin && d < HORDE.pounceMax && !blocked(g, e, Math.atan2(dy, dx))) {
    const [lo, hi] = HORDE.pounceCd;
    e.windup = HORDE.pounceWindup;
    e.chargeCd = HORDE.pounceWindup + HORDE.pounceTime + lo + ((e.wob * 3.7) % 1) * (hi - lo);
    e.ang = Math.atan2(dy, dx);
    g.events.push({ type: 'pounce', x: e.x, y: e.y });
    return { ang: null, sp: 0 };
  }
  return null;
}

/** Where a spitter aims its acid: led toward where you're walking, by difficulty. */
export function spitAim(g: Game, e: Enemy) {
  const q = leadPoint(g, e, SPITTER.speed * g.diff.enemyBulletSpeed, g.diff.aiLead);
  return Math.atan2(q.y - e.y, q.x - e.x);
}

/** A spitter in its firing band shuffles sideways round you rather than standing still; walls turn it back. */
export function spitterShuffle(g: Game, e: Enemy, { dx, dy }: Ctx): number {
  const toP = Math.atan2(dy, dx);
  let ang = toP + (Math.PI / 2) * e.side;
  if (blocked(g, e, ang)) { e.side = -e.side; ang = toP + (Math.PI / 2) * e.side; }
  return ang;
}
