import type { FlowField } from '../ai/flowfield';
import type { Difficulty, EnemyKind } from '../config';
import type { RNG } from '../core/rng';
import type { StageDef } from '../stages';
import type { Level } from '../world/level';
import type { Vec, World } from '../world/world';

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
}

export interface Enemy {
  kind: EnemyKind;
  x: number; y: number; r: number;
  hp: number; max: number; sp: number;
  cd: number; hit: number; ang: number; wob: number;
  alert: boolean;
  /** Boss charge: time left, cooldown, wind-up (Abomination telegraph) and locked heading. */
  charge: number; chargeCd: number; windup: number; lockAng: number;
  /** Abomination scream cooldown. */
  screamCd: number;
  dead: boolean;
  /** Walk-cycle phase, clothing tint index and muzzle-flash timer (presentation only). */
  step: number;
  tint: number;
  flash: number;
}

export interface Bullet {
  x: number; y: number; vx: number; vy: number; life: number; dmg: number; from: 'player' | 'enemy';
  /** Spitter acid: drawn as a glob and adds infection on hit. */
  acid?: boolean;
  inf?: number;
}

/** `piece`: the stage's collectible (journal page, fuse…); `goal`: the final pickup in the compound. */
export type ItemType = 'ammo' | 'med' | 'vial' | 'piece' | 'goal';
export interface Item { type: ItemType; x: number; y: number; n?: number; gone?: boolean; warned?: boolean }

export interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; c: string; s: number }
/** Ground splat. `ang`/`stretch` elongate it along the hit direction. */
export interface Decal { x: number; y: number; r: number; c: string; ang?: number; stretch?: number }
/** Floating world-space text, e.g. "FIREPOWER UP". */
export interface Popup { x: number; y: number; text: string; life: number; max: number; c: string; big?: boolean }
export interface Zone { x: number; y: number; r: number }
/** `kx/ky`: recoil kick offset; `ready`: false until the first frame snaps the camera to its target. */
export interface Camera { x: number; y: number; z: number; kx: number; ky: number; ready: boolean }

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
  | { type: 'shot'; x: number; y: number; power: number }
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
  | { type: 'scream'; x: number; y: number }
  | { type: 'locked' };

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
  shake: number;
  over: boolean;
}
