import {
  ABOMINATION, type Difficulty, type EnemyKind, KANE, KIND, SCAV, SIGHT_RANGE, SPITTER, T, TAU, ZOMBIE, isBoss, isHuman,
} from '../config';
import { type RNG, range } from '../core/rng';
import { acidShot, enemyShot, hurtPlayer } from './combat';
import { burst, shake } from './fx';
import type { Enemy, Game } from './types';

export function mkEnemy(r: RNG, diff: Difficulty, kind: EnemyKind, x: number, y: number): Enemy {
  const k = KIND[kind];
  const wob = range(r, 0, 6);
  return {
    kind, x, y, r: k.r, hp: k.hp, max: k.hp, sp: k.sp * diff.enemySpeed * range(r, 0.9, 1.1),
    cd: range(r, 0, 1), hit: 0, ang: 0, alert: false, wob,
    charge: 0, chargeCd: 4, windup: 0, lockAng: 0, screamCd: 6, dead: false,
    // Clothing tint comes from the wobble seed, so it costs no extra draw from the run RNG.
    step: wob, tint: Math.floor(wob * 997) % 16, flash: 0,
  };
}

/** Heading (or null to stand still) and speed for this frame. */
type Steer = { ang: number | null; sp: number };
/** Shared per-enemy frame context. */
type Ctx = { dx: number; dy: number; d: number; see: boolean; dt: number };

function scav(g: Game, e: Enemy, { dx, dy, d, see }: Ctx): Steer {
  let ang: number | null, sp = e.sp;
  if (!see || d > SCAV.holdMax) ang = see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y);
  else if (d < SCAV.holdMin) ang = Math.atan2(-dy, -dx);
  else {
    // Strafe around the player at mid range
    ang = Math.atan2(dy, dx) + (Math.PI / 2) * (Math.sin(e.wob * 0.3) > 0 ? 1 : -1);
    sp *= SCAV.strafeSpeed;
  }
  if (see && d < SCAV.fireRange && e.cd <= 0) {
    e.cd = range(g.rng, ...SCAV.fireCd) * g.diff.enemyFireDelay;
    enemyShot(g, e, Math.atan2(dy, dx) + range(g.rng, -SCAV.spread, SCAV.spread), SCAV.damage);
  }
  return { ang, sp };
}

/** Kane: charges at close range, fires 5-round volleys. */
function kane(g: Game, e: Enemy, { dx, dy, d, see, dt }: Ctx): Steer {
  const p = g.p;
  let sp = e.sp;
  e.chargeCd -= dt;
  if (e.charge > 0) { e.charge -= dt; sp *= KANE.chargeSpeed; }
  if (e.chargeCd <= 0 && see && d < KANE.chargeRange) {
    e.charge = KANE.chargeTime;
    e.chargeCd = range(g.rng, ...KANE.chargeCd) * g.diff.enemyFireDelay;
    g.hooks.radio('Kane', 'You want the cure? Come take it.');
    g.events.push({ type: 'charge', x: e.x, y: e.y });
  }
  const ang = see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y);
  if (see && e.cd <= 0 && e.charge <= 0) {
    e.cd = KANE.volleyCd * g.diff.enemyFireDelay;
    const b = Math.atan2(dy, dx), half = (KANE.volley - 1) / 2;
    for (let k = -half; k <= half; k++) enemyShot(g, e, b + k * KANE.volleyStep, KANE.damage);
  }
  if (d < e.r + p.r + 4 && e.charge > 0) { hurtPlayer(g, KANE.chargeDamage, 0); e.charge = 0; }
  return { ang, sp };
}

/**
 * The Abomination: lumbers after you, glows red during a wind-up, then charges in a straight line.
 * Bites up close, and screams every ~10 s to pull a pack of zombies in around it.
 */
function abomination(g: Game, e: Enemy, { dx, dy, d, see, dt }: Ctx): Steer {
  const A = ABOMINATION, p = g.p;
  e.chargeCd -= dt;
  e.screamCd -= dt;

  if (e.windup > 0) {
    e.windup -= dt;
    e.ang = Math.atan2(dy, dx);
    if (e.windup <= 0) {
      e.charge = A.chargeTime; e.lockAng = e.ang;
      g.events.push({ type: 'charge', x: e.x, y: e.y });
      shake(g, 3, 6);
    }
    return { ang: null, sp: 0 };
  }
  if (e.charge > 0) {
    e.charge -= dt;
    if (d < e.r + p.r + 4) {
      hurtPlayer(g, A.chargeDamage, A.chargeInfection);
      e.charge = 0;
    }
    return { ang: e.lockAng, sp: e.sp * A.chargeSpeed };
  }

  if (e.chargeCd <= 0 && see && d > A.chargeMin && d < A.chargeMax) {
    e.windup = A.windup;
    e.chargeCd = range(g.rng, ...A.chargeCd) * g.diff.enemyFireDelay;
    e.ang = Math.atan2(dy, dx);
    g.events.push({ type: 'windup', x: e.x, y: e.y });
    return { ang: null, sp: 0 }; // plant its feet: the wind-up is the player's cue to dodge
  }
  if (e.screamCd <= 0 && see) {
    e.screamCd = range(g.rng, ...A.screamCd) * g.diff.enemyFireDelay;
    scream(g, e);
  }
  if (d < e.r + p.r + 6 && e.cd <= 0) {
    const k = KIND.abomination;
    e.cd = A.biteCd;
    hurtPlayer(g, k.dmg ?? 0, k.inf ?? 0);
  }
  return { ang: see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y), sp: e.sp };
}

/** Summon a pack of walkers and runners on reachable tiles around the Abomination. */
export function scream(g: Game, e: Enemy) {
  let spawned = 0;
  for (let k = 0; k < ABOMINATION.screamAdds; k++) {
    for (let tries = 0; tries < 8; tries++) {
      const a = range(g.rng, 0, TAU), d = range(g.rng, 2.5, 5) * T;
      const q = g.world.snap(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d);
      if (q && g.flow.at(q.x, q.y) > 0) {
        g.enemies.push(mkEnemy(g.rng, g.diff, g.rng() < 0.4 ? 'runner' : 'walker', q.x, q.y));
        spawned++;
        break;
      }
    }
  }
  burst(g, e.x, e.y, '#9db46a', 16, 200);
  shake(g, 5);
  g.events.push({ type: 'scream', x: e.x, y: e.y });
  g.popups.push({ x: e.x, y: e.y - e.r - 14, text: 'SCREAM', life: 1.2, max: 1.2, c: '#ff8a7d' });
  g.hooks.radio('Command', 'It screamed. The horde heard it. Incoming!');
  return spawned;
}

/** Spitter: approaches to mid range, backs off if you close in, lobs acid. */
function spitter(g: Game, e: Enemy, { dx, dy, d, see }: Ctx): Steer {
  let ang: number | null;
  if (!see || d > SPITTER.holdMax) ang = d < T * 1.6 || see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y);
  else if (d < SPITTER.holdMin) ang = Math.atan2(-dy, -dx);
  else ang = null;
  if (see && d < SPITTER.range && e.cd <= 0) {
    e.cd = range(g.rng, ...SPITTER.cd) * g.diff.enemyFireDelay;
    acidShot(g, e, Math.atan2(dy, dx));
  } else if (d < e.r + g.p.r + 5 && e.cd <= 0) {
    const k = KIND.spitter;
    e.cd = ZOMBIE.biteCooldown;
    hurtPlayer(g, k.dmg ?? 0, k.inf ?? 0);
  }
  if (ang === null) e.ang = Math.atan2(dy, dx);
  return { ang, sp: e.sp };
}

function zombie(g: Game, e: Enemy, { dx, dy, d, see }: Ctx): Steer {
  let ang = d < T * 1.6 || (d < ZOMBIE.chaseRange && see) ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y);
  if (ang !== null) ang += Math.sin(e.wob) * 0.25;
  if (d < e.r + g.p.r + 5 && e.cd <= 0) {
    const k = KIND[e.kind];
    e.cd = ZOMBIE.biteCooldown;
    hurtPlayer(g, k.dmg ?? 0, k.inf ?? 0);
  }
  return { ang, sp: e.sp };
}

const ALERT_RANGE: Partial<Record<EnemyKind, number>> = {
  scav: SCAV.alertRange, kane: KANE.alertRange, abomination: ABOMINATION.alertRange,
};

export function updateEnemies(g: Game, dt: number) {
  const p = g.p;
  for (const e of g.enemies) {
    if (e.dead) continue;
    e.cd -= dt; e.hit = Math.max(0, e.hit - dt); e.wob += dt * 6;
    const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
    const guarded = isHuman(e.kind) || isBoss(e.kind);
    // Far-off horde zombies are recycled; humans and bosses stay at their posts.
    if (!guarded && d > ZOMBIE.despawnTiles * T) { e.dead = true; continue; }
    const see = d < SIGHT_RANGE && g.world.los(e.x, e.y, p.x, p.y);

    // Humans and bosses hold position until they see you or get shot.
    if (guarded) {
      if (!e.alert && ((d < (ALERT_RANGE[e.kind] ?? 0) && see) || e.hp < e.max)) e.alert = true;
      if (!e.alert) continue;
    }
    const c: Ctx = { dx, dy, d, see, dt };
    const s =
      e.kind === 'scav' ? scav(g, e, c)
      : e.kind === 'kane' ? kane(g, e, c)
      : e.kind === 'abomination' ? abomination(g, e, c)
      : e.kind === 'spitter' ? spitter(g, e, c)
      : zombie(g, e, c);

    if (s.ang !== null) {
      e.ang = s.ang;
      if (d > e.r + p.r) {
        const ox = e.x, oy = e.y;
        g.world.move(e, Math.cos(s.ang) * s.sp * dt, Math.sin(s.ang) * s.sp * dt);
        e.step += (Math.hypot(e.x - ox, e.y - oy) * 0.11 * 11) / e.r;
      }
    }
  }
  separate(g);
}

/** Push overlapping enemies apart. O(n²); fine at the current ~60-entity cap. */
function separate(g: Game) {
  const E = g.enemies;
  for (let i = 0; i < E.length; i++)
    for (let j = i + 1; j < E.length; j++) {
      const a = E[i], b = E[j], dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2), o = (rr - d) / 2, nx = dx / d, ny = dy / d;
        g.world.move(a, -nx * o, -ny * o);
        g.world.move(b, nx * o, ny * o);
      }
    }
}
