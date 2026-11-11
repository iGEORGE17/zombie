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
export interface Decal { x: number; y: number; r: number; c: string }
/** Floating world-space text, e.g. "FIREPOWER UP". */
export interface Popup { x: number; y: number; text: string; life: number; max: number; c: string }
export interface Zone { x: number; y: number; r: number }
export interface Camera { x: number; y: number; z: number }

export type EndReason = 'win' | 'hp' | 'inf';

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
  boss: Enemy;

  /** Pieces collected so far, and where each one is hidden. */
  pieces: number;
  piecePos: Vec[];
  kills: number;
  zone: Zone | null;
  goal: string;

  spawnT: number;
  flowT: number;
  shake: number;
  over: boolean;
}
