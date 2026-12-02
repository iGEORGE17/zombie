/** All tuning numbers live here so difficulty modes and content can scale them later. */

/** Tile size in world pixels. */
export const T = 32;
/** Map size in tiles. */
export const MW = 72;
export const MH = 56;
/** City block pitch in tiles: 2 road tiles + 7 block tiles. */
export const CELL = 9;
export const TAU = Math.PI * 2;

/**
 * Tile ids. `Compound` is the stage's goal block (lab, tower base…); `Tree` is any solid prop on park tiles.
 * `Water` and `Fence` stop bodies but not bullets or sight; `Deck` is walkable pier planking.
 */
export const Tile = { Ground: 0, Building: 1, Park: 2, Tree: 3, Wall: 4, Compound: 5, Water: 6, Fence: 7, Deck: 8 } as const;
export type TileId = (typeof Tile)[keyof typeof Tile];

/** Display metres per tile (used in radio/arrow distances). */
export const METRES_PER_TILE = 3;

export const PLAYER = {
  radius: 11,
  hp: 100,
  speed: 165,
  /** Auto-aim range for touch play. */
  autoAimRange: 430,
};

/** Bullet physics shared by every firepower level. `spread` is random jitter per bullet. */
export const GUN = { speed: 760, life: 0.7, spread: 0.04, muzzle: 14 };

/**
 * Firepower upgrades, earned by killing Ash Crew scavengers (the armed, red-headed humans).
 * Level 0 is the starting pistol. `fan` is the angle between bullets of one trigger pull.
 */
export interface FirepowerLevel { name: string; damage: number; shots: number; fan: number; cooldown: number }
export const FIREPOWER = {
  killsPerLevel: 2,
  levels: [
    { name: 'Pistol', damage: 24, shots: 1, fan: 0, cooldown: 0.17 },
    { name: 'Hot rounds', damage: 32, shots: 1, fan: 0, cooldown: 0.17 },
    { name: 'Twin shot', damage: 32, shots: 2, fan: 0.08, cooldown: 0.16 },
    { name: 'Triple shot', damage: 36, shots: 3, fan: 0.12, cooldown: 0.15 },
    { name: 'Max power', damage: 44, shots: 3, fan: 0.12, cooldown: 0.12 },
  ] as FirepowerLevel[],
};
export const MAX_POWER = FIREPOWER.levels.length - 1;
export const BAT = { cooldown: 0.42, swing: 0.18, range: 48, arc: 1.1, damage: 32 };

/** Dodge-dash: a quick burst of speed with a short window where nothing can hurt you. */
export const DASH = { speed: 900, time: 0.16, iframes: 0.26, cooldown: 1.1 };

/**
 * Special weapons, found in crates and dropped by Ash Crew. Limited ammo; when it runs out you are back
 * on the pistol. `damage` is per bullet before the firepower multiplier (SPECIAL_POWER_MULT).
 */
export type WeaponId = 'shotgun' | 'smg' | 'flamer' | 'launcher';
export interface WeaponDef {
  name: string;
  /** Rounds (or fuel) per pickup. */
  ammo: number;
  cooldown: number;
  damage: number;
  /** Bullets per trigger pull, the fan between them and random jitter per bullet. */
  shots: number; fan: number; spread: number;
  speed: number; life: number;
  /** Extra knockback per hit (px), and how many enemies each bullet passes through. */
  knock: number; pierce: number;
  /** Screen recoil per shot. */
  kick: number;
}
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  shotgun: { name: 'Shotgun', ammo: 16, cooldown: 0.55, damage: 22, shots: 7, fan: 0.09, spread: 0.05, speed: 720, life: 0.42, knock: 14, pierce: 0, kick: 7 },
  smg: { name: 'SMG', ammo: 120, cooldown: 0.07, damage: 15, shots: 1, fan: 0, spread: 0.09, speed: 820, life: 0.6, knock: 0, pierce: 0, kick: 1.6 },
  flamer: { name: 'Flamethrower', ammo: 100, cooldown: 0.05, damage: 9, shots: 1, fan: 0, spread: 0.18, speed: 330, life: 0.42, knock: 0, pierce: 4, kick: 0.6 },
  launcher: { name: 'Launcher', ammo: 6, cooldown: 0.8, damage: 0, shots: 1, fan: 0, spread: 0, speed: 0, life: 0, knock: 0, pierce: 0, kick: 8 },
};
/**
 * Short-range specials only fire when the auto-aim target is within this share of their reach;
 * beyond it the pistol covers, so holding fire never wastes shells or fuel on distant targets.
 */
export const SHORT_RANGE: Partial<Record<WeaponId, number>> = { shotgun: 0.95, flamer: 0.95 };
/**
 * Special-weapon damage multiplier by firepower level. It tracks the pistol's own damage-per-second curve
 * (FIREPOWER: about 1×, 1.3×, 2.8×, 5×, 7.8× from level 0 to 4) so a special stays roughly 1.2–1.5× the pistol
 * at every level and is never a downgrade. Grenades scale by the square root, so bosses can't be one-shot.
 */
export const SPECIAL_POWER_MULT = [1, 1.3, 2.5, 4.2, 6];
/** Grenades: lob range limit, flight time, blast radius and damage. Flamer drops a small fire pool every Nth flame. */
export const GRENADE = { range: 380, flight: 0.55, radius: 92, damage: 140 };
export const FLAMER = { poolEvery: 6, poolRadius: 34 };
/** Weapon crates per map, and the chance an Ash Crew member drops a weapon instead of supplies. */
export const WEAPON_DROPS = { crates: 3, ashCrewChance: 0.15 };

export type EnemyKind =
  | 'walker' | 'runner' | 'brute' | 'spitter' | 'bloater'
  | 'scav' | 'torch'
  | 'kane' | 'abomination' | 'patient0' | 'vex' | 'matriarch';
export interface KindStats { hp: number; sp: number; r: number; dmg?: number; inf?: number }
export const KIND: Record<EnemyKind, KindStats> = {
  walker: { hp: 40, sp: 52, r: 11, dmg: 11, inf: 4 },
  runner: { hp: 26, sp: 108, r: 10, dmg: 8, inf: 3 },
  brute: { hp: 170, sp: 38, r: 15, dmg: 22, inf: 7 },
  spitter: { hp: 34, sp: 46, r: 11, dmg: 6, inf: 3 },
  bloater: { hp: 70, sp: 36, r: 15, dmg: 8, inf: 5 },
  scav: { hp: 60, sp: 72, r: 11 },
  torch: { hp: 55, sp: 66, r: 11 },
  kane: { hp: 650, sp: 62, r: 17 },
  abomination: { hp: 1500, sp: 44, r: 26, dmg: 22, inf: 9 },
  patient0: { hp: 1100, sp: 60, r: 19, dmg: 16, inf: 8 },
  vex: { hp: 950, sp: 70, r: 16 },
  matriarch: { hp: 2400, sp: 46, r: 28, dmg: 24, inf: 10 },
};
/** Armed humans (Ash Crew, Kane, Vex). */
export const isHuman = (k: EnemyKind) => k === 'scav' || k === 'torch' || k === 'kane' || k === 'vex';
/** Rank-and-file Ash Crew: their kills power up the gun. */
export const isAshCrew = (k: EnemyKind) => k === 'scav' || k === 'torch';
export const isBoss = (k: EnemyKind) => k === 'kane' || k === 'abomination' || k === 'patient0' || k === 'vex' || k === 'matriarch';
/** Infected: everything that isn't human, including the Abomination. */
export const isZombie = (k: EnemyKind) => !isHuman(k);

/** Max distance any enemy can see the player (still needs line of sight). */
export const SIGHT_RANGE = 480;
export const ZOMBIE = { biteCooldown: 0.85, chaseRange: 300, despawnTiles: 30 };
export const SCAV = {
  alertRange: 400, holdMax: 270, holdMin: 150, strafeSpeed: 0.6,
  fireRange: 460, fireCd: [0.9, 1.4] as const, spread: 0.08, damage: 9,
};
/** Kane, Stage 1 boss: charges and fires 5-round volleys. */
export const KANE = {
  alertRange: 330, chargeRange: 300, chargeTime: 0.55, chargeCd: [4, 6] as const, chargeSpeed: 3.4,
  chargeDamage: 18, volleyCd: 1.35, volley: 5, volleyStep: 0.16, damage: 11,
};
export const ENEMY_BULLET = { speed: 400, life: 1.3 };
/** Ash Crew footsoldiers (scav, torch) that think as a squad. Bosses don't use this. */
export const isCrew = (k: EnemyKind) => k === 'scav' || k === 'torch';
/**
 * Ash Crew tactics (src/ai/crew.ts). Times in seconds, distances in px.
 * searchTime: how long they check your last-seen spot before hunting you down again.
 * cover*: after taking a hit they duck out of your sight for coverTime, at most once per coverCd.
 * strafeFlip: seconds between strafe-direction changes (also flips on hitting a wall).
 * callRadius: a crew member who spots you or gets shot alerts the rest within this range.
 * flankAngle: flankers circle this far (radians) around you from the squad's holder.
 * roleInterval: how often the squad re-picks holder and flankers.
 * barkCd: per-enemy gap between callouts; barkGap: minimum gap between any two callouts.
 * rushSpread: spread multiplier for shots fired while running a flank (none are fired running for cover).
 */
export const CREW = {
  searchTime: 4, coverTime: [1.2, 2] as const, coverCd: 5, coverRadius: 4, coverHp: 0.75,
  strafeFlip: [1.5, 3] as const, callRadius: 8 * T, flankAngle: 1.35, roleInterval: 1,
  barkCd: 6, barkGap: 1.6, rushSpread: 3,
};

/**
 * Zombie pack instincts (src/ai/horde.ts). Distances in px, times in seconds.
 * surround*: a zombie that sees you with packmates already lined up ahead of it (within surroundCone
 *   radians of its bearing from you) swings out surroundPer radians per packmate, up to surroundMax, to come
 *   at you from an open side. The swing fades out between surroundNear + surroundRamp and surroundNear.
 * pounce*: a runner between pounceMin and pounceMax crouches for pounceWindup (the tell), then leaps
 *   for pounceTime at pounceSpeed× along a locked heading, led by pounceLead × the difficulty's aiLead.
 *   pounceCd: seconds between leaps.
 * bruteMass: brutes shoulder through the pack (mass multiplier when overlapping bodies push apart).
 */
export const HORDE = {
  surroundCone: 0.5, surroundPer: 0.35, surroundMax: 0.95, surroundNear: 1.5 * T, surroundRamp: 3 * T,
  pounceMin: 1.6 * T, pounceMax: 3.4 * T, pounceWindup: 0.4, pounceTime: 0.3, pounceSpeed: 2.6,
  pounceCd: [4, 6] as const, pounceLead: 0.5,
  spitStrafe: 0.5, bruteMass: 3,
};

/** Spitter: hangs back and lobs slow acid that raises infection. */
export const SPITTER = {
  holdMax: 270, holdMin: 150, range: 320, cd: [2.0, 2.8] as const,
  speed: 230, life: 1.7, damage: 5, infection: 7,
};

/** The Abomination, Stage 2 boss: telegraphed charges, a heavy bite, and a scream that summons the horde. */
export const ABOMINATION = {
  alertRange: 380,
  windup: 0.7, chargeTime: 0.8, chargeSpeed: 4.2, chargeCd: [4.5, 6.5] as const, chargeMin: 90, chargeMax: 360,
  chargeDamage: 26, chargeInfection: 8,
  biteCd: 1.1,
  screamCd: [9, 12] as const, screamAdds: 5,
};

/** Bloater: slow, swollen; bursts into an acid cloud when killed or when it reaches you. */
export const BLOATER = { burstRadius: 80, contactDamage: 8 };

/** Ground hazards. Damage and infection are per second while you stand in them. */
export const HAZARD = {
  tick: 0.25,
  acid: { life: 4.5, radius: 80, dps: 4, ips: 7, zombieDps: 0 },
  fire: { life: 3.8, radius: 58, dps: 16, ips: 0, zombieDps: 45 },
};

/** Torch: Ash Crew who hang back and lob molotovs. */
export const TORCH = { holdMax: 300, holdMin: 170, range: 360, cd: [3, 4.5] as const, scatter: 26 };
export const MOLOTOV = { flight: 0.85 };

/** Patient Zero, Stage 3 boss: acid novas, splits off a pack at 66 % and 33 % health. */
export const PATIENT0 = {
  alertRange: 360, windup: 0.6, novaCd: [5.5, 7.5] as const, novaShots: 10, novaRange: 420,
  splitAt: [0.66, 0.33], splitRunners: 4, biteCd: 1,
};

/** Vex, Stage 4 boss: shotgun spreads, molotov volleys, and dashes once below half health. */
export const VEX = {
  alertRange: 380, holdMax: 300, holdMin: 160, fireRange: 420, fireCd: [1, 1.4] as const, pellets: 3, spread: 0.14, damage: 9,
  volleyCd: [5, 7] as const, volley: 3, volleySpread: 70, lobRange: 380,
  dashCd: [3.5, 5] as const, dashRange: 320, dashTime: 0.45, dashSpeed: 3.6, dashDamage: 16,
};

/** The Matriarch, Stage 5 boss: charges and broods; enraged below half health (faster, acid novas). */
export const MATRIARCH = {
  alertRange: 400,
  windup: 0.75, chargeTime: 0.85, chargeSpeed: 4, chargeCd: [5, 7] as const, chargeMin: 90, chargeMax: 380,
  chargeDamage: 28, chargeInfection: 10, biteCd: 1.1,
  broodCd: [8, 11] as const, brood: 4,
  phase2: 0.5, enrage: 1.25, phase2Cd: 0.7, novaCd: [5, 7] as const, novaShots: 12,
};

export const SPAWN = {
  initialDelay: 2,
  baseCap: 12, capPerSec: 1 / 8, capPerPage: 6, maxCap: 48,
  baseInterval: 0.8, intervalDecay: 1 / 400, minInterval: 0.25,
  minTiles: 13, maxTiles: 21, tries: 20,
  runnerChance: 0.3, bruteChance: 0.08,
};

export const PICKUP = { radius: 22, med: 35, vial: 18, pageCure: 8 };
/** Share of zombie drops that are ammo / med (rest are vials). Scavs always drop. */
export const ZOMBIE_DROP = { ammo: 0.54, med: 0.77 };
/** Seconds between flow-field rebuilds. */
export const FLOW_INTERVAL = 0.25;

/**
 * Difficulty presets. Multipliers are relative to the base numbers above;
 * `standard` is the original game exactly (all multipliers 1).
 */
export type DifficultyId = 'beginner' | 'standard';
export interface Difficulty {
  id: DifficultyId;
  label: string;
  blurb: string;
  /** Infection fill rate per second (100 = turned). */
  infectionPerSec: number;
  startAmmo: number;
  /** Rounds per ammo box. */
  ammoPickup: number;
  /** Chance a dead zombie drops something. */
  zombieDropChance: number;
  /** Multiplier on all enemy move speeds. */
  enemySpeed: number;
  /** Multiplier on all damage and bite infection taken. */
  enemyDamage: number;
  /** Multiplier on enemy shot / charge cooldowns (higher = slower). */
  enemyFireDelay: number;
  /** Multiplier on enemy bullet speed (lower = easier to dodge). */
  enemyBulletSpeed: number;
  /** How much of your movement the Ash Crew lead their shots by (0 = aim where you are, 1 = perfect lead). */
  aiLead: number;
  /** Whether the Ash Crew split up to flank you. */
  aiFlank: boolean;
  /** Multiplier on the Ash Crew's cover cooldown (higher = they duck less often). */
  aiCoverCd: number;
  /** Seconds an Ash Crew member needs after spotting you (or you reappearing) before firing. */
  aiReact: number;
  /** Whether runners crouch and pounce when they get close. */
  aiPounce: boolean;
  /** Multiplier on time between horde spawns (higher = slower). */
  spawnInterval: number;
  /** Multiplier on the horde size cap. */
  spawnCap: number;
  /** Seconds before runners / brutes join the horde. */
  runnerAfter: number;
  bruteAfter: number;
  /** Multiplier on each stage's par time. */
  parScale: number;
}

export const DIFFICULTY: Record<DifficultyId, Difficulty> = {
  beginner: {
    id: 'beginner',
    label: 'Beginner',
    blurb: 'Slower horde, 1000 rounds, 12 min before you turn.',
    infectionPerSec: 100 / 720,
    startAmmo: 1000,
    ammoPickup: 40,
    zombieDropChance: 0.22,
    enemySpeed: 0.75,
    enemyDamage: 0.65,
    enemyFireDelay: 1.5,
    enemyBulletSpeed: 0.75,
    aiLead: 0.25,
    aiFlank: false,
    aiCoverCd: 1.6,
    aiReact: 0.5,
    aiPounce: false,
    spawnInterval: 1.6,
    spawnCap: 0.6,
    runnerAfter: 90,
    bruteAfter: 240,
    parScale: 1.4,
  },
  standard: {
    id: 'standard',
    label: 'Standard',
    blurb: 'The full outbreak. 7 min before you turn.',
    infectionPerSec: 100 / 420,
    startAmmo: 90,
    ammoPickup: 24,
    zombieDropChance: 0.13,
    enemySpeed: 1,
    enemyDamage: 1,
    enemyFireDelay: 1,
    enemyBulletSpeed: 1,
    aiLead: 0.5,
    aiFlank: true,
    aiCoverCd: 1,
    aiReact: 0.45,
    aiPounce: true,
    spawnInterval: 1,
    spawnCap: 1,
    runnerAfter: 40,
    bruteAfter: 120,
    parScale: 1,
  },
};
