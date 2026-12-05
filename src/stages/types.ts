import type { EnemyKind, WeaponId } from '../config';

export type StageId = 'dead-city' | 'radio-tower' | 'quarantine-ward' | 'harbor-docks' | 'okoro-lab';
/** Map generator: Dead City's street grid, or a stage-specific layout. */
export type Layout = 'downtown' | 'ironworks' | 'campus' | 'harbor' | 'island';
export type PieceStyle = 'page' | 'fuse' | 'keycard' | 'canister' | 'drive';
export interface SpawnExtra { kind: EnemyKind; chance: number; after: number }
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
  /** What the solid props on park tiles look like: broadleaf (mango/neem), palms, baobabs, mangroves, or yard clutter. */
  props: 'trees' | 'palms' | 'baobab' | 'mangrove' | 'crates' | 'barrels';
  /**
   * 3D building style: 'concrete' blocks with lit windows (default), 'zinc' compounds with rusted
   * corrugated gable roofs, 'mud' adobe houses with crenellated parapets, 'huts' round thatched huts.
   */
  build?: 'concrete' | 'zinc' | 'mud' | 'huts';
  /** Fog/haze colour "r,g,b" in 3D (default a pale violet night mist): harmattan dust, creek mist. */
  fogRgb?: string;
  /** Roadside kiosks, umbrella stalls and generators along the pavements (3D). */
  stalls?: boolean;
  /** Boats on the water: motor launches (port) or dugout canoes (creeks). */
  boats?: 'launch' | 'canoe';
  /** How the goal block is drawn. */
  compound: 'lab' | 'tower' | 'hospital' | 'dock' | 'bunker';
  /** Weather: rain streaks and ambience; fog (0..1) thickens the dark and shortens your light. */
  rain?: boolean;
  fog?: number;
  /** Sea colours [base, ripple], pier wood, fence steel (stages with that terrain). */
  water?: [string, string];
  deck?: string;
  fence?: string;
  /** 'dirt': unmarked tracks, no lane lines or crosswalks. */
  roads?: 'asphalt' | 'dirt';
  /** Goal marker / glow colour, "r,g,b". */
  goalRgb: string;
  mini: { ground: RGB; road: RGB; building: RGB; park: RGB; prop: RGB; wall: RGB; compound: RGB; water?: RGB; deck?: RGB; fence?: RGB };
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
  /** How the map is laid out, and its block mix. */
  layout: Layout;
  city: { parkChance: number; alleyChance: number };
  /** City block [i, j] of the goal compound (boss arena and final objective). */
  goal: { i: number; j: number };
  /** Start tile (the player spawns at its centre). Must be a road tile. */
  start: { x: number; y: number };
  /** Where the opening walkers and the roaming Ash Crew are placed. */
  areas: { startWalkers: TileRect; roamingScavs: TileRect };
  theme: Theme;

  /** The three things you collect. */
  piece: { noun: string; hud: string; look: string; style: PieceStyle };
  pieces: { cell: [number, number]; text: string }[];
  /** Ash Crew per guard camp at piece k: campBase + k. */
  campBase: number;
  /** The final pickup in the compound once the boss is dead. */
  goalItem: { style: 'antidote' | 'console' | 'sample' | 'boat' | 'synth' };
  boss: { kind: Extract<EnemyKind, 'kane' | 'abomination' | 'patient0' | 'vex' | 'matriarch'>; name: string; guards: { kind: EnemyKind; n: number }[] };
  /** Every Nth Ash Crew member (camps and roamers) is a molotov-throwing Torch. */
  torchEvery?: number;
  /**
   * Horde for this stage. Each extra costs exactly one RNG draw once its time has come, checked in order,
   * so a stage without extras keeps the original spawn sequence. `horde` scales the cap and the spawn rate.
   */
  spawn: { extras: SpawnExtra[]; horde?: number };
  /** In-run music track. */
  music?: 'run' | 'run2';
  /** Special weapons that can turn up in crates and Ash Crew drops on this stage. */
  weapons: WeaponId[];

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
