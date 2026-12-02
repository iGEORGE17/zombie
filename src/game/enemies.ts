import {
  ABOMINATION, BLOATER, CREW, type Difficulty, type EnemyKind, HORDE, KANE, KIND, MATRIARCH, PATIENT0, SCAV, SIGHT_RANGE, SPITTER, T, TAU,
  TORCH, VEX, ZOMBIE, isBoss, isHuman,
} from '../config';
import { type RNG, range } from '../core/rng';
import { crewSteer, leadShot, leadThrow, newMind, updateSquad } from '../ai/crew';
import { pounce, sideOf, spitAim, spitterShuffle, surround } from '../ai/horde';
import { acidShot, burstBloater, enemyShot, hurtPlayer, lobMolotov } from './combat';
import { burst, shake } from './fx';
import type { Enemy, Game } from './types';

export function mkEnemy(r: RNG, diff: Difficulty, kind: EnemyKind, x: number, y: number): Enemy {
  const k = KIND[kind];
  const wob = range(r, 0, 6);
  return {
    kind, x, y, r: k.r, hp: k.hp, max: k.hp, sp: k.sp * diff.enemySpeed * range(r, 0.9, 1.1),
    cd: range(r, 0, 1), hit: 0, ang: 0, alert: false, wob,
    charge: 0, chargeCd: 4, windup: 0, lockAng: 0, screamCd: 6, novaCd: 4, phase: 0, dead: false,
    // Clothing tint comes from the wobble seed, so it costs no extra draw from the run RNG.
    step: wob, tint: Math.floor(wob * 997) % 16, flash: 0, side: sideOf(wob), crew: newMind(wob),
  };
}

/**
 * Heading (or null to stand still) and speed for this frame. `rush`: an Ash Crew member running to
 * cover or round a flank, so its shots go wide (or it holds fire while running for cover).
 */
export type Steer = { ang: number | null; sp: number; rush?: 'cover' | 'flank' };
/** Shared per-enemy frame context. */
export type Ctx = { dx: number; dy: number; d: number; see: boolean; dt: number };

const chase = (g: Game, e: Enemy, { dx, dy, see }: Ctx) => (see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y));

/** Vex's footwork: close in, back off when crowded, strafe at mid range. (The Ash Crew use src/ai/crew.ts.) */
function holdRange(g: Game, e: Enemy, { dx, dy, d, see }: Ctx, holdMin: number, holdMax: number): Steer {
  if (!see || d > holdMax) return { ang: see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y), sp: e.sp };
  if (d < holdMin) return { ang: Math.atan2(-dy, -dx), sp: e.sp };
  return { ang: Math.atan2(dy, dx) + (Math.PI / 2) * (Math.sin(e.wob * 0.3) > 0 ? 1 : -1), sp: e.sp * SCAV.strafeSpeed };
}

/** Melee bite on a cooldown when touching the player. True if it bit. */
function bite(g: Game, e: Enemy, d: number, cooldown: number, reach = 6) {
  if (d >= e.r + g.p.r + reach || e.cd > 0) return false;
  const k = KIND[e.kind];
  e.cd = cooldown;
  hurtPlayer(g, k.dmg ?? 0, k.inf ?? 0);
  return true;
}

/** Ash Crew gunman: squad tactics from crew.ts, and shots led toward where you're walking. */
function scav(g: Game, e: Enemy, c: Ctx): Steer {
  const s = crewSteer(g, e, c, SCAV.holdMin, SCAV.holdMax, SCAV.strafeSpeed);
  if (c.see && c.d < SCAV.fireRange && e.cd <= 0 && s.rush !== 'cover') {
    e.cd = range(g.rng, ...SCAV.fireCd) * g.diff.enemyFireDelay;
    const spread = SCAV.spread * (s.rush === 'flank' ? CREW.rushSpread : 1);
    enemyShot(g, e, leadShot(g, e) + range(g.rng, -spread, spread), SCAV.damage);
  }
  return s;
}

/** Torch: Ash Crew who keep their distance and lob molotovs where you are heading. */
function torch(g: Game, e: Enemy, c: Ctx): Steer {
  const s = crewSteer(g, e, c, TORCH.holdMin, TORCH.holdMax, SCAV.strafeSpeed);
  if (c.see && c.d < TORCH.range && e.cd <= 0 && !s.rush) {
    e.cd = range(g.rng, ...TORCH.cd) * g.diff.enemyFireDelay;
    const a = range(g.rng, 0, TAU), off = range(g.rng, 0, TORCH.scatter), q = leadThrow(g);
    lobMolotov(g, e, q.x + Math.cos(a) * off, q.y + Math.sin(a) * off);
  }
  return s;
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

interface ChargeCfg {
  windup: number; chargeTime: number; chargeSpeed: number; chargeCd: readonly [number, number];
  chargeMin: number; chargeMax: number; chargeDamage: number; chargeInfection: number;
}

/**
 * Telegraphed charge (Abomination, Matriarch): plant feet and glow during the wind-up, then rush in a
 * straight line. Returns the steer while the charge owns this frame, or null to let the boss act normally.
 */
function windupCharge(g: Game, e: Enemy, { dx, dy, d, see, dt }: Ctx, A: ChargeCfg, cdScale = 1): Steer | null {
  e.chargeCd -= dt;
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
    if (d < e.r + g.p.r + 4) {
      hurtPlayer(g, A.chargeDamage, A.chargeInfection);
      e.charge = 0;
    }
    return { ang: e.lockAng, sp: e.sp * A.chargeSpeed };
  }
  if (e.chargeCd <= 0 && see && d > A.chargeMin && d < A.chargeMax) {
    e.windup = A.windup;
    e.chargeCd = range(g.rng, ...A.chargeCd) * g.diff.enemyFireDelay * cdScale;
    e.ang = Math.atan2(dy, dx);
    g.events.push({ type: 'windup', x: e.x, y: e.y });
    return { ang: null, sp: 0 }; // plant its feet: the wind-up is the player's cue to dodge
  }
  return null;
}

/**
 * The Abomination: lumbers after you, glows red during a wind-up, then charges in a straight line.
 * Bites up close, and screams every ~10 s to pull a pack of zombies in around it.
 */
function abomination(g: Game, e: Enemy, c: Ctx): Steer {
  const A = ABOMINATION;
  e.screamCd -= c.dt;
  const charging = windupCharge(g, e, c, A);
  if (charging) return charging;
  if (e.screamCd <= 0 && c.see) {
    e.screamCd = range(g.rng, ...A.screamCd) * g.diff.enemyFireDelay;
    scream(g, e);
  }
  bite(g, e, c.d, A.biteCd);
  return { ang: chase(g, e, c), sp: e.sp };
}

/** Spawn `n` enemies on reachable tiles 2.5–5 tiles around `e`. `pick` chooses each one's kind. */
function summon(g: Game, e: Enemy, n: number, pick: () => EnemyKind) {
  let spawned = 0;
  for (let k = 0; k < n; k++) {
    for (let tries = 0; tries < 8; tries++) {
      const a = range(g.rng, 0, TAU), d = range(g.rng, 2.5, 5) * T;
      const q = g.world.snap(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d);
      if (q && g.flow.at(q.x, q.y) > 0) {
        g.enemies.push(mkEnemy(g.rng, g.diff, pick(), q.x, q.y));
        spawned++;
        break;
      }
    }
  }
  return spawned;
}

/** Summon a pack of walkers and runners on reachable tiles around the Abomination. */
export function scream(g: Game, e: Enemy) {
  const spawned = summon(g, e, ABOMINATION.screamAdds, () => (g.rng() < 0.4 ? 'runner' : 'walker'));
  burst(g, e.x, e.y, '#9db46a', 16, 200);
  shake(g, 5);
  g.events.push({ type: 'scream', x: e.x, y: e.y });
  g.popups.push({ x: e.x, y: e.y - e.r - 14, text: 'SCREAM', life: 1.2, max: 1.2, c: '#ff8a7d' });
  g.hooks.radio('Command', 'It screamed. The horde heard it. Incoming!');
  return spawned;
}

/** A ring of acid globs in every direction. */
export function acidNova(g: Game, e: Enemy, shots: number) {
  const a0 = range(g.rng, 0, TAU);
  for (let k = 0; k < shots; k++) acidShot(g, e, a0 + (k * TAU) / shots, true);
  burst(g, e.x, e.y, '#b6d84a', 18, 160);
  g.events.push({ type: 'nova', x: e.x, y: e.y });
}

/** Patient Zero: chases and bites, winds up acid novas, and splits off a pack at each health threshold. */
function patient0(g: Game, e: Enemy, c: Ctx): Steer {
  const P = PATIENT0;
  while (e.phase < P.splitAt.length && e.hp <= e.max * P.splitAt[e.phase]) {
    e.phase++;
    split(g, e);
  }
  e.novaCd -= c.dt;
  if (e.windup > 0) {
    e.windup -= c.dt;
    e.ang = Math.atan2(c.dy, c.dx);
    if (e.windup <= 0) acidNova(g, e, P.novaShots);
    return { ang: null, sp: 0 };
  }
  if (e.novaCd <= 0 && c.see && c.d < P.novaRange) {
    e.windup = P.windup;
    e.novaCd = range(g.rng, ...P.novaCd) * g.diff.enemyFireDelay;
    g.events.push({ type: 'windup', x: e.x, y: e.y });
    return { ang: null, sp: 0 };
  }
  bite(g, e, c.d, P.biteCd);
  return { ang: chase(g, e, c), sp: e.sp };
}

/** Patient Zero sheds runners and a bloater. */
export function split(g: Game, e: Enemy) {
  let n = 0;
  const spawned = summon(g, e, PATIENT0.splitRunners + 1, () => (n++ === 0 ? 'bloater' : 'runner'));
  burst(g, e.x, e.y, '#c9e07a', 26, 240, 1.3);
  shake(g, 6);
  g.events.push({ type: 'split', x: e.x, y: e.y });
  g.popups.push({ x: e.x, y: e.y - e.r - 14, text: 'SPLIT', life: 1.2, max: 1.2, c: '#c9e07a', big: true });
  g.hooks.radio('Command', "It's splitting! Watch the runners.");
  return spawned;
}

/** Vex: holds range with shotgun spreads, lobs molotov volleys, and dashes at you once below half health. */
function vex(g: Game, e: Enemy, c: Ctx): Steer {
  const V = VEX, p = g.p, fd = g.diff.enemyFireDelay;
  e.chargeCd -= c.dt;
  e.novaCd -= c.dt;
  if (e.charge > 0) {
    e.charge -= c.dt;
    if (c.d < e.r + p.r + 4) { hurtPlayer(g, V.dashDamage, 0); e.charge = 0; }
    return { ang: e.lockAng, sp: e.sp * V.dashSpeed };
  }
  if (e.hp < e.max * 0.5 && e.chargeCd <= 0 && c.see && c.d < V.dashRange) {
    e.charge = V.dashTime;
    e.lockAng = Math.atan2(c.dy, c.dx);
    e.chargeCd = range(g.rng, ...V.dashCd) * fd;
    g.events.push({ type: 'charge', x: e.x, y: e.y });
    if (e.phase === 0) { e.phase = 1; g.hooks.radio('Vex', "You're tougher than Kane said. Doesn't matter."); }
    return { ang: e.lockAng, sp: e.sp * V.dashSpeed };
  }
  const s = holdRange(g, e, c, V.holdMin, V.holdMax);
  if (c.see && c.d < V.fireRange && e.cd <= 0) {
    e.cd = range(g.rng, ...V.fireCd) * fd;
    const b = Math.atan2(c.dy, c.dx), half = (V.pellets - 1) / 2;
    for (let k = -half; k <= half; k++) enemyShot(g, e, b + k * V.spread, V.damage);
  }
  if (c.see && c.d < V.lobRange && e.novaCd <= 0) {
    e.novaCd = range(g.rng, ...V.volleyCd) * fd;
    for (let k = 0; k < V.volley; k++) {
      const a = (k * TAU) / V.volley + range(g.rng, 0, 1), off = k === 0 ? 0 : V.volleySpread;
      lobMolotov(g, e, p.x + Math.cos(a) * off, p.y + Math.sin(a) * off);
    }
  }
  return s;
}

/**
 * The Matriarch: telegraphed charges and broods of zombies. Below half health she enrages:
 * faster, shorter cooldowns, and acid novas between charges.
 */
function matriarch(g: Game, e: Enemy, c: Ctx): Steer {
  const M = MATRIARCH;
  if (e.phase === 0 && e.hp <= e.max * M.phase2) {
    e.phase = 1;
    e.sp *= M.enrage;
    e.novaCd = 1.5;
    burst(g, e.x, e.y, '#ff6a4d', 34, 280, 1.6);
    shake(g, 9, 12);
    g.events.push({ type: 'phase', x: e.x, y: e.y });
    g.popups.push({ x: e.x, y: e.y - e.r - 16, text: 'ENRAGED', life: 1.6, max: 1.6, c: '#ff6a4d', big: true });
    g.hooks.radio('Command', "Okoro... it's her. What's left of her. Don't stop shooting!");
  }
  const scale = e.phase ? M.phase2Cd : 1;
  e.screamCd -= c.dt;
  e.novaCd -= c.dt;
  const charging = windupCharge(g, e, c, M, scale);
  if (charging) return charging;
  if (e.screamCd <= 0 && c.see) {
    e.screamCd = range(g.rng, ...M.broodCd) * g.diff.enemyFireDelay * scale;
    brood(g, e);
  }
  if (e.phase && e.novaCd <= 0 && c.see) {
    e.novaCd = range(g.rng, ...M.novaCd) * g.diff.enemyFireDelay;
    acidNova(g, e, M.novaShots);
  }
  bite(g, e, c.d, M.biteCd);
  return { ang: chase(g, e, c), sp: e.sp };
}

/** The Matriarch births a brood: bloaters and walkers (more runners once enraged). */
export function brood(g: Game, e: Enemy) {
  let n = 0;
  const spawned = summon(g, e, MATRIARCH.brood, () => (n++ < 2 ? 'bloater' : e.phase ? 'runner' : 'walker'));
  burst(g, e.x, e.y, '#9db46a', 18, 200);
  shake(g, 5);
  g.events.push({ type: 'scream', x: e.x, y: e.y });
  g.popups.push({ x: e.x, y: e.y - e.r - 14, text: 'BROOD', life: 1.2, max: 1.2, c: '#ff8a7d' });
  return spawned;
}

/**
 * Spitter: approaches to mid range, backs off if you close in, and shuffles sideways in between.
 * Lobs acid led toward where you're walking, and steps the other way after each spit.
 */
function spitter(g: Game, e: Enemy, c: Ctx): Steer {
  const { dx, dy, d, see } = c;
  let ang: number | null, sp = e.sp;
  if (!see || d > SPITTER.holdMax) ang = d < T * 1.6 || see ? Math.atan2(dy, dx) : g.flow.dir(e.x, e.y, e.side);
  else if (d < SPITTER.holdMin) ang = Math.atan2(-dy, -dx);
  else { ang = spitterShuffle(g, e, c); sp *= HORDE.spitStrafe; }
  if (see && d < SPITTER.range && e.cd <= 0) {
    e.cd = range(g.rng, ...SPITTER.cd) * g.diff.enemyFireDelay;
    acidShot(g, e, spitAim(g, e));
    e.side = -e.side;
  } else bite(g, e, d, ZOMBIE.biteCooldown, 5);
  if (ang === null) e.ang = Math.atan2(dy, dx);
  return { ang, sp };
}

/** Bloater: shambles at you and bursts on contact (no points for that one). */
function bloater(g: Game, e: Enemy, c: Ctx): Steer {
  if (c.d < e.r + g.p.r + 4) {
    e.dead = true;
    hurtPlayer(g, BLOATER.contactDamage, 0);
    burstBloater(g, e);
    return { ang: null, sp: 0 };
  }
  return zombie(g, e, c);
}

/** Runner: chases like any zombie, but crouches and pounces from a few tiles out. */
function runner(g: Game, e: Enemy, c: Ctx): Steer {
  const s = pounce(g, e, c);
  if (!s) return zombie(g, e, c);
  if (e.charge > 0 && bite(g, e, c.d, ZOMBIE.biteCooldown, 5)) e.charge = 0; // landed on you
  return s;
}

/**
 * Walker, brute (and the fallback for any infected): follows the flow field round walls, and once it can
 * see you comes at you from an open side of the pack (src/ai/horde.ts).
 */
function zombie(g: Game, e: Enemy, c: Ctx): Steer {
  const { dx, dy, d, see } = c;
  let ang = d < T * 1.6 ? Math.atan2(dy, dx) : d < ZOMBIE.chaseRange && see ? surround(g, e, c) : g.flow.dir(e.x, e.y, e.side);
  if (ang !== null) ang += Math.sin(e.wob) * 0.25;
  bite(g, e, d, ZOMBIE.biteCooldown, 5);
  return { ang, sp: e.sp };
}

const ALERT_RANGE: Partial<Record<EnemyKind, number>> = {
  scav: SCAV.alertRange, torch: SCAV.alertRange, kane: KANE.alertRange, abomination: ABOMINATION.alertRange,
  patient0: PATIENT0.alertRange, vex: VEX.alertRange, matriarch: MATRIARCH.alertRange,
};

const AI: Partial<Record<EnemyKind, (g: Game, e: Enemy, c: Ctx) => Steer>> = {
  scav, torch, kane, abomination, patient0, vex, matriarch, spitter, bloater, runner,
};

export function updateEnemies(g: Game, dt: number) {
  const p = g.p;
  updateSquad(g, dt);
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
    const s = (AI[e.kind] ?? zombie)(g, e, { dx, dy, d, see, dt });
    if (e.dead) continue;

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

/** Shove weight when bodies overlap: bigger bodies push smaller ones aside, and brutes barge through. */
const mass = (e: Enemy) => e.r * e.r * (e.kind === 'brute' ? HORDE.bruteMass : 1);

/** Push overlapping enemies apart, the lighter one further. O(n²); fine at the current ~60-entity cap. */
export function separate(g: Game) {
  const E = g.enemies;
  for (let i = 0; i < E.length; i++)
    for (let j = i + 1; j < E.length; j++) {
      const a = E[i], b = E[j], dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2), o = rr - d, nx = dx / d, ny = dy / d, ma = mass(a), mb = mass(b);
        const oa = (o * mb) / (ma + mb), ob = o - oa;
        g.world.move(a, -nx * oa, -ny * oa);
        g.world.move(b, nx * ob, ny * ob);
      }
    }
}
