import type { EnemyKind } from '../config';

export type StageId = 'dead-city' | 'radio-tower';
type RGB = [number, number, number];
/** Inclusive tile rect [x0, y0, x1, y1]. */
export type TileRect = [number, number, number, number];

/** Everything that makes the city look like this stage. */
export interface Theme {
  /** Minimap caption. */
  mapName: string;
  ground: string;
  roadSpeck: string;
  lane: string;
  sidewalk: string;
  curb: string;
  crosswalk: string;
  /** Rain puddle fill. */
  puddle: string;
  /** [fill, outline] */
  block: [string, string];
  park: [string, string];
  wall: [string, string];
  compoundFloor: [string, string];
  /** Roof colour: lightness = base + shade × 7. */
  roof: { hue: number; sat: number; acSat: number; base: number };
  cars: string[];
  /** What the solid props on park tiles look like. */
  props: 'trees' | 'crates';
  /** How the goal block is drawn. */
  compound: 'lab' | 'tower';
  /** Goal marker / glow colour, "r,g,b". */
  goalRgb: string;
  mini: { ground: RGB; road: RGB; building: RGB; park: RGB; prop: RGB; wall: RGB; compound: RGB };
}

export interface StageDef {
  id: StageId;
  number: number;
  name: string;
  /** One line for the stage picker. */
  blurb: string;
  /** Menu briefing paragraphs; **text** is shown highlighted. */
  brief: string[];
  seed: number;
  /** Par time in seconds on Standard (beat it for a star). */
  par: number;
  city: { parkChance: number; alleyChance: number };
  /** City block [i, j] of the goal compound (boss arena and final objective). */
  goal: { i: number; j: number };
  /** Start tile (the player spawns at its centre). Must be a road tile. */
  start: { x: number; y: number };
  /** Where the opening walkers and the roaming Ash Crew are placed. */
  areas: { startWalkers: TileRect; roamingScavs: TileRect };
  theme: Theme;

  /** The three things you collect. */
  piece: { noun: string; hud: string; look: string; style: 'page' | 'fuse' };
  pieces: { cell: [number, number]; text: string }[];
  /** Ash Crew per guard camp at piece k: campBase + k. */
  campBase: number;
  /** The final pickup in the compound once the boss is dead. */
  goalItem: { style: 'antidote' | 'console' };
  boss: { kind: Extract<EnemyKind, 'kane' | 'abomination'>; name: string; guards: { kind: EnemyKind; n: number }[] };
  /** Extra horde types for this stage. */
  spawn: { spitterChance: number; spitterAfter: number };

  story: {
    intro: string;
    /** Radio label when a piece is picked up, e.g. "Journal page 2/3". */
    pieceLabel: (n: number, total: number) => string;
    pieceGoal: (n: number) => string;
    allFound: string;
    bossGoal: string;
    lockedWho: string;
    locked: string;
    bossDown: string;
    finalGoal: string;
    /** Hints: early tip, heading to the compound, during the boss fight, after the boss. */
    tip: string;
    goalHint: string;
    fightHint: string;
    finalHint: string;
  };
  win: { eye: string; title: string; text: string };
}
