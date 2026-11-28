import { CREW, ENEMY_BULLET, MOLOTOV, T, TAU, isCrew } from '../config';
import type { Ctx, Steer } from '../game/enemies';
import type { CrewMind, Enemy, Game } from '../game/types';
import type { Vec } from '../world/world';

/**
 * Ash Crew tactics: lead your movement, duck into cover when hit, search where they last saw you,
 * and work as a squad (one holds range while others flank, plus short callouts).
 * Damage, fire rate and health are unchanged; this only changes where they stand and aim.
 * Everything is deterministic from the enemy's own state, so it draws nothing from the run RNG.
 */

/** Fresh brain. `wob` is the enemy's per-spawn random seed, reused for variety without extra RNG draws. */
export function newMind(wob: number): CrewMind {
  const [lo, hi] = CREW.strafeFlip;
  return {
    seenX: 0, seenY: 0, lostT: -1,
    strafe: wob > 3 ? 1 : -1, strafeT: lo + ((wob * 7.3) % 1) * (hi - lo),
    coverT: 0, coverX: 0, coverY: 0, coverCd: 0,
    role: 0, barkCd: 0, rallied: false,
  };
}

/** Shortest signed difference between two angles, in (-π, π]. */
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Where to aim so a shot at `speed` meets you if you keep walking. `frac` scales the lead
 * (difficulty): 0 aims at you, 1 is a perfect intercept. Uses walking velocity only, so a dash beats it.
 */
export function leadPoint(g: Game, e: Enemy, speed: number, frac: number): Vec {
  const p = g.p, vx = p.vx * frac, vy = p.vy * frac;
  let t = Math.hypot(p.x - e.x, p.y - e.y) / speed;
  t = Math.hypot(p.x + vx * t - e.x, p.y + vy * t - e.y) / speed; // one refinement is plenty at these speeds
  return { x: p.x + vx * t, y: p.y + vy * t };
}

/** Bullet heading for a gunman, led by difficulty. */
export function leadShot(g: Game, e: Enemy) {
  const q = leadPoint(g, e, ENEMY_BULLET.speed * g.diff.enemyBulletSpeed, g.diff.aiLead);
  return Math.atan2(q.y - e.y, q.x - e.x);
}

/** Molotov landing point: where you'll be when it lands, led by difficulty. */
export function leadThrow(g: Game): Vec {
  const p = g.p, t = (MOLOTOV.flight / g.diff.enemyBulletSpeed) * g.diff.aiLead;
  return { x: p.x + p.vx * t, y: p.y + p.vy * t };
}

/** A short callout above the enemy, rate-limited per enemy and across the squad. */
export function bark(g: Game, e: Enemy, text: string) {
  if (g.barkT > 0 || e.crew.barkCd > 0) return;
  g.barkT = CREW.barkGap;
  e.crew.barkCd = CREW.barkCd;
  g.popups.push({ x: e.x, y: e.y - e.r - 12, text, life: 1.1, max: 1.1, c: '#ff9b6b' });
}

/**
 * A nearby tile out of your line of sight that this enemy can run straight to, preferring
 * close tiles that keep it near its fighting distance. Null when there's nowhere to hide.
 */
export function findCover(g: Game, e: Enemy, holdMid: number): Vec | null {
  const p = g.p;
  let best: Vec | null = null, bs = Infinity;
  for (let k = 0; k < 12; k++) {
    const a = (k * TAU) / 12 + e.wob, r = (2 + (k % 3)) * T * (CREW.coverRadius / 4);
    const q = g.world.snap(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r);
    if (!q || g.flow.at(q.x, q.y) < 0) continue;
    if (g.world.los(q.x, q.y, p.x, p.y) || !g.world.los(e.x, e.y, q.x, q.y)) continue;
    const s = Math.hypot(q.x - e.x, q.y - e.y) + Math.abs(Math.hypot(q.x - p.x, q.y - p.y) - holdMid) * 0.5;
    if (s < bs) { bs = s; best = q; }
  }
  return best;
}

/** Called once when a crew member goes alert: wakes the rest of the squad nearby and tells them where you are. */
function rally(g: Game, e: Enemy, see: boolean) {
  e.crew.rallied = true;
  const p = g.p;
  for (const o of g.enemies) {
    if (o === e || o.dead || o.alert || !isCrew(o.kind) || Math.hypot(o.x - e.x, o.y - e.y) > CREW.callRadius) continue;
    o.alert = true;
    o.crew.rallied = true; // heard it from a squadmate; don't chain across the whole map
    o.crew.seenX = p.x; o.crew.seenY = p.y; o.crew.lostT = 0;
  }
  bark(g, e, see ? 'Contact!' : 'Taking fire!');
}

/** Once a second: the crew member nearest you holds; the others who can see you circle out to flank. */
export function assignRoles(g: Game) {
  const p = g.p;
  const squad = g.enemies.filter((e) => !e.dead && e.alert && isCrew(e.kind));
  for (const e of squad) if (!g.diff.aiFlank || e.crew.lostT !== 0) e.crew.role = 0;
  if (!g.diff.aiFlank) return;
  const engaged = squad.filter((e) => e.crew.lostT === 0)
    .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
  if (engaged.length < 2) { for (const e of engaged) e.crew.role = 0; return; }
  engaged[0].crew.role = 0;
  const hb = Math.atan2(engaged[0].y - p.y, engaged[0].x - p.x);
  engaged.slice(1).forEach((e, i) => {
    // First flanker goes round whichever side it's already on; the next takes the other side, and so on.
    const natural = wrap(Math.atan2(e.y - p.y, e.x - p.x) - hb) >= 0 ? 1 : -1;
    const side = i % 2 === 0 ? natural : -natural;
    if (e.crew.role === 0) bark(g, e, 'Flanking!');
    e.crew.role = side;
  });
}

/** Squad-level timers; runs once per step before any crew member thinks. */
export function updateSquad(g: Game, dt: number) {
  g.barkT -= dt;
  g.crewT -= dt;
  if (g.crewT <= 0) {
    g.crewT = CREW.roleInterval;
    assignRoles(g);
  }
}

/** Would a step along `ang` put this enemy into a wall? */
const blocked = (g: Game, e: Enemy, ang: number) =>
  g.world.hits(e.x + Math.cos(ang) * (e.r + 10), e.y + Math.sin(ang) * (e.r + 10), e.r);

/**
 * Heading that circles you on side `s` (±1), drifting in or out to stay between holdMin and holdMax.
 * Flips `side` once (via the returned value) if that way is walled off.
 */
function orbit(g: Game, e: Enemy, d: number, s: number, holdMin: number, holdMax: number): { ang: number; s: number } {
  const p = g.p, be = Math.atan2(e.y - p.y, e.x - p.x);
  const out = d < holdMin ? 0.7 : d > holdMax ? -0.7 : 0;
  const head = (side: number) => Math.atan2(Math.sin(be + side * (Math.PI / 2)) + Math.sin(be) * out, Math.cos(be + side * (Math.PI / 2)) + Math.cos(be) * out);
  let ang = head(s);
  if (blocked(g, e, ang)) { s = -s; ang = head(s); }
  return { ang, s };
}

/** Movement for scav and torch. Firing stays in their own AI; this decides where they stand. */
export function crewSteer(g: Game, e: Enemy, c: Ctx, holdMin: number, holdMax: number, strafeSpeed: number): Steer {
  const m = e.crew, p = g.p, { dt, d, dx, dy, see } = c;
  m.barkCd -= dt; m.coverCd -= dt; m.strafeT -= dt;
  if (!m.rallied) rally(g, e, see);

  if (see) {
    // Spotting you (or you stepping back into view) takes a moment to react to before the first shot.
    if (m.lostT !== 0) e.cd = Math.max(e.cd, g.diff.aiReact);
    m.seenX = p.x; m.seenY = p.y; m.lostT = 0;
  }
  else if (m.lostT >= 0) m.lostT += dt;

  // In cover: run to the spot, then stay down until the timer runs out. If you can see them there, it's blown.
  if (m.coverT > 0) {
    m.coverT -= dt;
    const cd = Math.hypot(m.coverX - e.x, m.coverY - e.y);
    if (cd > 6) return { ang: Math.atan2(m.coverY - e.y, m.coverX - e.x), sp: e.sp * 1.15, rush: 'cover' };
    if (!see) { e.ang = Math.atan2(dy, dx); return { ang: null, sp: 0 }; }
    m.coverT = 0;
  }
  // Just took a hit while in the open and hurting: get out of your sight for a moment.
  if (see && e.hit > 0 && e.hp < e.max * CREW.coverHp && m.coverCd <= 0) {
    m.coverCd = CREW.coverCd * g.diff.aiCoverCd;
    const q = findCover(g, e, (holdMin + holdMax) / 2);
    if (q) {
      const [lo, hi] = CREW.coverTime;
      m.coverT = lo + ((e.wob * 3.7) % 1) * (hi - lo);
      m.coverX = q.x; m.coverY = q.y;
      bark(g, e, 'Taking fire!');
      return { ang: Math.atan2(q.y - e.y, q.x - e.x), sp: e.sp * 1.15, rush: 'cover' };
    }
  }

  if (!see) {
    // Check the last place they saw you before falling back to hunting you down.
    if (m.lostT >= 0 && m.lostT < CREW.searchTime) {
      const sx = m.seenX - e.x, sy = m.seenY - e.y;
      if (Math.hypot(sx, sy) > T * 0.6) {
        return { ang: g.world.los(e.x, e.y, m.seenX, m.seenY) ? Math.atan2(sy, sx) : g.flow.dir(e.x, e.y), sp: e.sp };
      }
      bark(g, e, 'Lost sight!');
      m.lostT = Math.max(m.lostT, CREW.searchTime - 0.8); // a short look around, then hunt
      return { ang: null, sp: 0 };
    }
    return { ang: g.flow.dir(e.x, e.y), sp: e.sp };
  }

  if (d > holdMax && m.role === 0) return { ang: Math.atan2(dy, dx), sp: e.sp };

  // Flankers circle toward their side of the holder until they're well round, then hold like anyone else.
  if (m.role !== 0) {
    const holder = g.enemies.find((o) => o.alert && !o.dead && isCrew(o.kind) && o.crew.role === 0 && o.crew.lostT === 0);
    if (holder) {
      const hb = Math.atan2(holder.y - p.y, holder.x - p.x), be = Math.atan2(e.y - p.y, e.x - p.x);
      const off = wrap(be - (hb + m.role * CREW.flankAngle));
      if (Math.abs(off) > 0.3) {
        const o = orbit(g, e, d, off > 0 ? -1 : 1, holdMin, holdMax);
        if (o.s !== (off > 0 ? -1 : 1)) m.role = -m.role; // walled off: go round the other way next time
        return { ang: o.ang, sp: e.sp * 0.9, rush: 'flank' };
      }
    }
  }

  if (d > holdMax) return { ang: Math.atan2(dy, dx), sp: e.sp };
  if (m.strafeT <= 0) {
    const [lo, hi] = CREW.strafeFlip;
    m.strafe = -m.strafe;
    m.strafeT = lo + ((e.wob * 5.1) % 1) * (hi - lo);
  }
  const o = orbit(g, e, d, m.strafe, holdMin, holdMax);
  m.strafe = o.s;
  return { ang: o.ang, sp: d < holdMin ? e.sp : e.sp * strafeSpeed };
}
