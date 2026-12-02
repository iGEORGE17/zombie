import { FlowField } from '../ai/flowfield';
import { DIFFICULTY, type Difficulty, type EnemyKind, FIREPOWER, PLAYER, SPAWN, T, TAU, WEAPON_DROPS } from '../config';
import { type RNG, range } from '../core/rng';
import { compoundCentre, pieceArea, startPos } from '../stages';
import type { Level } from '../world/level';
import { mkEnemy } from './enemies';
import { type Kit, kitStats } from './kit';
import { placeObjective } from './missions';
import type { EndReason, Game, Hooks, ItemType } from './types';

export interface RunOptions {
  diff?: Difficulty;
  /** Run-time randomness; pass a seeded RNG for reproducible runs. */
  rng?: RNG;
  /** Cosmetic randomness (particles, casings); defaults to Math.random. */
  fxRng?: RNG;
  /** Field-kit upgrades bought between runs (none: the base game). */
  kit?: Kit;
}

/** Set up a run of the level's stage: pieces, Ash Crew camps, boss, supplies, opening walkers. */
export function newGame(level: Level, hooks: Hooks, { diff = DIFFICULTY.standard, rng = Math.random, fxRng = Math.random, kit }: RunOptions = {}): Game {
  const { world, stage } = level;
  const stats = kitStats(kit);
  const mk = (kind: EnemyKind, x: number, y: number) => mkEnemy(rng, diff, kind, x, y);
  const lair = compoundCentre(stage);
  const start = startPos(stage);
  const boss = mk(stage.boss.kind, lair.x, lair.y);
  const g: Game = {
    stage, level, world, flow: new FlowField(), rng, fxRng, hooks, diff,
    cam: { x: 0, y: 0, z: 1, kx: 0, ky: 0, ready: false },
    t: 0,
    p: {
      x: start.x, y: start.y, r: PLAYER.radius, hp: stats.maxHp, inf: 0, ammo: diff.startAmmo + stats.ammo,
      cd: 0, ang: 0, hurt: 0, swing: 0, target: null, step: 0, flash: 0, inHazard: false,
      // A head start in firepower counts as the scav kills that would have earned it.
      power: stats.power, scavKills: stats.power * FIREPOWER.killsPerLevel,
      dashT: 0, dashCd: 0, iframes: 0, dashAng: 0, special: null, useSpecial: false, flameN: 0, vx: 0, vy: 0, stats,
    },
    enemies: [], bullets: [], items: [], fx: [], decals: [], popups: [], corpses: [], casings: [], flashes: [], hazards: [], hazardT: 0, ghosts: [], events: [], boss,
    pieces: 0, piecePos: [], kills: 0, zone: null, goal: '',
    score: 0, streak: 0, streakT: 0, bestStreak: 0,
    spawnT: SPAWN.initialDelay, flowT: 0, crewT: 0, barkT: 0, shake: 0, over: false,
  };

  g.piecePos = stage.pieces.map((pc) => world.walkableTileIn(rng, ...pieceArea(pc.cell)));

  // Ash Crew: every Nth one is a Torch on stages that have them (no extra RNG draws either way).
  let crew = 0;
  const ash = (): EnemyKind => (stage.torchEvery && ++crew % stage.torchEvery === 0 ? 'torch' : 'scav');
  // Ash Crew camps guard each piece, more for later pieces
  g.piecePos.forEach((pp, k) => {
    for (let n = 0; n < stage.campBase + k; n++) {
      const a = range(rng, 0, TAU), d = range(rng, 2.5, 5) * T;
      const q = world.snap(pp.x + Math.cos(a) * d, pp.y + Math.sin(a) * d);
      if (q) g.enemies.push(mk(ash(), q.x, q.y));
    }
  });
  // Roaming Ash Crew away from the start
  for (let n = 0; n < 5; n++) {
    const q = world.walkableTileIn(rng, ...stage.areas.roamingScavs);
    g.enemies.push(mk(ash(), q.x, q.y));
  }
  // The boss and its guards
  g.enemies.push(boss);
  for (const { kind, n } of stage.boss.guards)
    for (let k = 0; k < n; k++) g.enemies.push(mk(kind, lair.x + range(rng, -60, 60), lair.y + range(rng, -60, 60)));
  // Supplies anywhere on the map
  const supply: ItemType[] = ['ammo', 'ammo', 'med', 'vial'];
  for (let n = 0; n < 26; n++) {
    const q = world.walkableTileIn(rng, 1, 1, 70, 54);
    g.items.push({ type: supply[n % supply.length], x: q.x, y: q.y });
  }
  // A few walkers near the start
  for (let n = 0; n < 6; n++) {
    const q = world.walkableTileIn(rng, ...stage.areas.startWalkers);
    g.enemies.push(mk('walker', q.x, q.y));
  }

  placeObjective(g);
  // Weapon crates last, so they never shift the draws that place everything above.
  if (stage.weapons.length) {
    for (let n = 0; n < WEAPON_DROPS.crates; n++) {
      const q = world.walkableTileIn(rng, 1, 1, 70, 54);
      g.items.push({ type: 'weapon', w: stage.weapons[Math.floor(rng() * stage.weapons.length)], x: q.x, y: q.y });
    }
  }
  g.flow.compute(world.grid, g.p.x, g.p.y);
  hooks.radio('Command', stage.story.intro);
  return g;
}

/** Ends the run once; later calls are ignored. */
export function endGame(g: Game, reason: EndReason) {
  if (g.over) return;
  g.over = true;
  g.hooks.end(reason);
}
