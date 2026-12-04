import type { FlowField } from '../ai/flowfield';
import type { Difficulty, EnemyKind, WeaponId } from '../config';
import type { RNG } from '../core/rng';
import type { StageDef } from '../stages';
import type { Level } from '../world/level';
import type { KitStats } from './kit';
import type { Vec, World } from '../world/world';
import type { Projection } from './camera';

export interface Player {
  x: number; y: number; r: number;
  hp: number; inf: number; ammo: number;
  /** Weapon cooldown, aim angle, hurt flash and bat swing timers. */
  cd: number; ang: number; hurt: number; swing: number;
  /** Current auto-aim lock (null in manual aim or with nothing in range). */
  target: Enemy | null;
  /** Firepower level (0 = base pistol) and the scavenger kills that earn it. */
  power: number;
  scavKills: number;
  /** Walk-cycle phase (advances with distance moved) and the muzzle-flash timer. */
  step: number;
  flash: number;
  /** Was standing in a hazard last tick (for the hurt cue on entry). */
  inHazard: boolean;
  /** Dodge-dash: time left in the dash, cooldown, invulnerability left, and its heading. */
  dashT: number; dashCd: number; iframes: number; dashAng: number;
  /** Special weapon carried (null: pistol only), and whether it is the one in hand. */
  special: { id: WeaponId; ammo: number } | null;
  useSpecial: boolean;
  /** Counts flamer shots, to drop a fire pool every few. */
  flameN: number;
  /** Smoothed walking velocity (px/s); not updated mid-dash. Ash Crew lead their shots with it. */
  vx: number; vy: number;
  /** Max health, speed, dash cooldown and vial strength for this run, from the field kit (src/game/kit.ts). */
  stats: KitStats;
}

export interface Enemy {
  kind: EnemyKind;
  x: number; y: number; r: number;
  hp: number; max: number; sp: number;
  cd: number; hit: number; ang: number; wob: number;
  alert: boolean;
  /** Charge (bosses) or pounce (runners): time left, cooldown, wind-up telegraph and locked heading. */
  charge: number; chargeCd: number; windup: number; lockAng: number;
  /** Abomination scream / Matriarch brood cooldown, and the acid-nova / molotov-volley cooldown. */
  screamCd: number;
  novaCd: number;
  /** Boss phase: Patient Zero splits done, Matriarch enraged (1). */
  phase: number;
  dead: boolean;
  /** Walk-cycle phase, clothing tint index and muzzle-flash timer (presentation only). */
  step: number;
  tint: number;
  flash: number;
  /** ±1: which way a zombie goes round its packmates, and a spitter's sidestep (src/ai/horde.ts). */
  side: number;
  /** Ash Crew brain (src/ai/crew.ts); unused by other kinds. */
  crew: CrewMind;
}

/** What an Ash Crew member knows and intends. */
export interface CrewMind {
  /** Where they last saw you, and seconds since they lost sight (-1: never seen). */
  seenX: number; seenY: number; lostT: number;
  /** Strafe side (±1) and time until it next flips. */
  strafe: number; strafeT: number;
  /** Time left in cover (0: not in cover), its tile, and the cooldown before ducking again. */
  coverT: number; coverX: number; coverY: number; coverCd: number;
  /** Squad role: 0 holds range, ±1 flanks to that side. */
  role: number;
  /** Seconds until this one may call out again. */
  barkCd: number;
  /** Has already raised the alarm to the squad (or heard it from them). */
  rallied: boolean;
}

export interface Bullet {
  x: number; y: number; vx: number; vy: number; life: number; dmg: number; from: 'player' | 'enemy';
  /** Spitter acid: drawn as a glob and adds infection on hit. */
  acid?: boolean;
  inf?: number;
  /** Molotov: arcs from (sx, sy) to (tx, ty) over `T` seconds, ignoring walls, and bursts into fire. */
  lob?: { sx: number; sy: number; tx: number; ty: number; T: number };
  /** Player grenade: a lob that explodes for area damage instead of fire. */
  grenade?: boolean;
  /** Flamer flame: drawn as fire, passes through `pierce` more enemies, never hits the same one twice. */
  flame?: boolean;
  pierce?: number;
  hits?: Enemy[];
  /** Extra knockback on hit (shotgun). */
  knock?: number;
}

/** A pool on the ground that hurts while you stand in it. Fire also burns zombies. */
export interface Hazard { kind: 'acid' | 'fire'; x: number; y: number; r: number; life: number; max: number; seed: number; hurtsPlayer: boolean }

/** `piece`: the stage's collectible (journal page, fuse…); `goal`: the final pickup in the compound. */
export type ItemType = 'ammo' | 'med' | 'vial' | 'piece' | 'goal' | 'weapon';
/** `w`: which weapon a `weapon` crate holds. */
export interface Item { type: ItemType; x: number; y: number; n?: number; w?: WeaponId; gone?: boolean; warned?: boolean }

/** A fading copy of the player left behind by a dash. */
export interface Ghost { x: number; y: number; ang: number; life: number }

export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; s: number }
/** Ground splat. `ang`/`stretch` elongate it along the hit direction. */
export interface Decal { x: number; y: number; r: number; c: string; ang?: number; stretch?: number }
/** Floating world-space text, e.g. "FIREPOWER UP". */
export interface Popup { x: number; y: number; text: string; life: number; max: number; c: string; big?: boolean }
export interface Zone { x: number; y: number; r: number }
/** `kx/ky`: recoil kick offset; `ready`: false until the first frame snaps the camera to its target. */
export interface Camera {
  x: number; y: number; z: number; kx: number; ky: number; ready: boolean;
  /** Set by the 3D renderer: its screen ↔ ground mapping. Absent: the 2D scale-and-offset (src/game/camera.ts). */
  proj?: Projection;
  /** Behind-the-shoulder view: the facing (world radians) the 3D camera sits behind. Absent: overhead. */
  yaw?: number;
}

/** A body left behind on death: slides back with the hit, settles, then fades. */
export interface Corpse { kind: EnemyKind; x: number; y: number; r: number; ang: number; tint: number; vx: number; vy: number; life: number; max: number }
/** Spent brass ejected by the player's gun. */
export interface Casing { x: number; y: number; vx: number; vy: number; rot: number; vr: number; life: number }
/** Short-lived light source (muzzle flashes, impacts, explosions) for the lighting pass. */
export interface Flash { x: number; y: number; r: number; life: number; max: number; rgb: string }

export type EndReason = 'win' | 'hp' | 'inf';

/**
 * Things that happened this step, for the presentation layer (sound, hit-stop, HUD bumps).
 * The simulation only appends; main.ts drains the queue every frame.
 */
export type GameEvent =
  | { type: 'shot'; x: number; y: number; power: number; weapon: WeaponId | 'pistol' }
  | { type: 'dash'; x: number; y: number }
  | { type: 'boom'; x: number; y: number }
  | { type: 'equip'; weapon: WeaponId | 'pistol' }
  | { type: 'enemyShot'; x: number; y: number; boss: boolean }
  | { type: 'acid'; x: number; y: number }
  | { type: 'hit'; x: number; y: number; kind: EnemyKind }
  | { type: 'kill'; x: number; y: number; kind: EnemyKind; points: number; streak: number }
  | { type: 'batSwing'; x: number; y: number }
  | { type: 'wallHit'; x: number; y: number; from: 'player' | 'enemy' }
  | { type: 'hurt'; dmg: number; inf: number }
  | { type: 'pickup'; x: number; y: number; item: ItemType }
  | { type: 'powerUp'; level: number }
  | { type: 'windup'; x: number; y: number }
  | { type: 'charge'; x: number; y: number }
  | { type: 'pounce'; x: number; y: number }
  | { type: 'scream'; x: number; y: number }
  | { type: 'locked' }
  | { type: 'burst'; x: number; y: number }
  | { type: 'glass'; x: number; y: number }
  | { type: 'nova'; x: number; y: number }
  | { type: 'split'; x: number; y: number }
  | { type: 'phase'; x: number; y: number };

/** Outbound side effects. The simulation never touches the DOM directly. */
export interface Hooks {
  radio(who: string, text: string, cls?: string): void;
  objective(text: string): void;
  end(reason: EndReason): void;
}

export interface Game {
  stage: StageDef;
  level: Level;
  world: World;
  flow: FlowField;
  /** Run-time randomness (spawns, drops, spread). World gen uses its own seeded RNG. */
  rng: RNG;
  /** Cosmetic randomness (particles, casings, splats), kept apart so effects never change the run. */
  fxRng: RNG;
  hooks: Hooks;
  diff: Difficulty;
  /** Written by the renderer each frame; read by mouse aiming. */
  cam: Camera;

  t: number;
  p: Player;
  enemies: Enemy[];
  bullets: Bullet[];
  items: Item[];
  fx: Particle[];
  decals: Decal[];
  popups: Popup[];
  corpses: Corpse[];
  casings: Casing[];
  flashes: Flash[];
  hazards: Hazard[];
  ghosts: Ghost[];
  /** Countdown to the next hazard damage tick. */
  hazardT: number;
  events: GameEvent[];
  boss: Enemy;

  /** Pieces collected so far, and where each one is hidden. */
  pieces: number;
  piecePos: Vec[];
  kills: number;
  zone: Zone | null;
  goal: string;

  /** Kill score so far, the current kill streak (kills within STREAK.window of each other) and its timer. */
  score: number;
  streak: number;
  streakT: number;
  bestStreak: number;

  spawnT: number;
  flowT: number;
  /** Ash Crew squad timers: next role reassignment, and the gap before any crew member may call out again. */
  crewT: number;
  barkT: number;
  shake: number;
  over: boolean;
}
