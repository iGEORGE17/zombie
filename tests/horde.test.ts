import { afterEach, describe, expect, it } from 'vitest';
import { spitAim } from '../src/ai/horde';
import { DIFFICULTY, type DifficultyId, type EnemyKind, HORDE, KIND, MH, MW, T, Tile } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { mkEnemy, separate } from '../src/game/enemies';
import { newGame } from '../src/game/state';
import type { Enemy, Game } from '../src/game/types';
import { update } from '../src/game/update';
import { Input } from '../src/input/input';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

/** Arena centre, in tiles. */
const CX = Math.floor(MW / 2), CY = Math.floor(MH / 2);
const px = (tx: number) => (tx + 0.5) * T;

/** A quiet 31×31-tile open square in the middle of Dead City: no horde, no items, the boss parked. */
function arena(diff: DifficultyId = 'standard') {
  const level = makeLevel(STAGES[0], true);
  const grid = level.world.grid;
  for (let y = CY - 15; y <= CY + 15; y++) for (let x = CX - 15; x <= CX + 15; x++) grid[y * MW + x] = Tile.Ground;
  const g = newGame(level, { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY[diff], rng: mulberry32(5), fxRng: mulberry32(6) });
  g.enemies = []; g.items = []; g.spawnT = Infinity;
  g.p.x = px(CX); g.p.y = px(CY);
  return g;
}

function add(g: Game, kind: EnemyKind, x: number, y: number): Enemy {
  const e = mkEnemy(g.rng, g.diff, kind, x, y);
  g.enemies.push(e);
  return e;
}

/** Step the sim with the player standing still and immortal. */
function run(g: Game, seconds: number, each?: () => void) {
  const input = new Input();
  for (let t = 0; t < seconds - 1e-9; t += 0.05) {
    g.p.hp = 1e9; g.p.inf = 0;
    update(g, input, 0.05);
    each?.();
  }
}

/** Each enemy's bearing from the player, relative to due east. */
const bearings = (g: Game) => g.enemies.map((e) => Math.atan2(e.y - g.p.y, e.x - g.p.x));

const saved = { ...HORDE };
afterEach(() => Object.assign(HORDE, saved));

describe('Zombie pack instincts', () => {
  it('a column of walkers fans out to come at you from both sides, not single file', () => {
    const spread = (on: boolean) => {
      HORDE.surroundPer = on ? saved.surroundPer : 0;
      const g = arena();
      for (let k = 0; k < 6; k++) add(g, 'walker', g.p.x + (4 + k * 1.2) * T, g.p.y);
      run(g, 2.5);
      const b = bearings(g);
      return { north: b.filter((a) => a < -0.2).length, south: b.filter((a) => a > 0.2).length, width: Math.max(...b) - Math.min(...b) };
    };
    const off = spread(false), on = spread(true);
    expect(on.north).toBeGreaterThan(0);
    expect(on.south).toBeGreaterThan(0);
    expect(on.width).toBeGreaterThan(off.width * 2);
  });

  it('a lone walker still comes straight at you', () => {
    const g = arena();
    const e = add(g, 'walker', g.p.x + 6 * T, g.p.y);
    run(g, 1.5);
    expect(Math.abs(e.y - g.p.y)).toBeLessThan(T * 0.6);
    expect(e.x).toBeLessThan(g.p.x + 6 * T - KIND.walker.sp * 0.6);
  });

  it('out of sight, the pack takes both staircase routes round a diagonal', () => {
    const g = arena();
    g.flow.compute(g.world.grid, g.p.x, g.p.y);
    const x = px(CX + 5), y = px(CY + 5);
    const a = g.flow.dir(x, y, -1)!, b = g.flow.dir(x, y, 1)!;
    expect(Math.abs(Math.cos(a))).toBeCloseTo(1); // one heads along the row...
    expect(Math.abs(Math.sin(b))).toBeCloseTo(1); // ...the other down the column
  });

  it('runners crouch (the tell), then pounce along a locked heading', () => {
    const g = arena();
    const e = add(g, 'runner', g.p.x + 2.6 * T, g.p.y);
    e.chargeCd = 0;
    run(g, 0.05);
    expect(e.windup).toBeGreaterThan(0);
    expect(g.events.some((v) => v.type === 'pounce')).toBe(true); // the snarl cue
    const x0 = e.x;
    run(g, HORDE.pounceWindup - 0.1);
    expect(e.x).toBeCloseTo(x0, 0); // planted during the crouch

    // You sidestep two tiles north just as it leaps: it sails on along the old line and misses.
    while (e.windup > 0) run(g, 0.05);
    g.p.y -= 2 * T;
    let hurt = 0;
    const hp = () => { hurt += 1e9 - g.p.hp; };
    run(g, HORDE.pounceTime, hp);
    expect(Math.abs(e.y - (g.p.y + 2 * T))).toBeLessThan(4);
    expect(x0 - e.x).toBeGreaterThan(e.sp * HORDE.pounceTime * 1.8);
    expect(hurt).toBe(0);
  });

  it('runners do not pounce on Beginner', () => {
    const g = arena('beginner');
    const e = add(g, 'runner', g.p.x + 2.6 * T, g.p.y);
    e.chargeCd = 0;
    let crouched = false;
    run(g, 1, () => { if (e.windup > 0) crouched = true; });
    expect(crouched).toBe(false);
  });

  it('spitters lead their acid toward where you are walking, and shuffle sideways at range', () => {
    const g = arena();
    const e = add(g, 'spitter', g.p.x, g.p.y - 6 * T);
    g.p.vx = 150; g.p.vy = 0;
    expect(Math.cos(spitAim(g, e))).toBeGreaterThan(0.1); // aimed east of you, where you're going
    g.p.vx = 0;
    const x0 = e.x;
    run(g, 1);
    const d = Math.hypot(e.x - g.p.x, e.y - g.p.y);
    expect(Math.abs(e.x - x0)).toBeGreaterThan(10);
    expect(d).toBeGreaterThan(130);
  });

  it('brutes shoulder through the pack instead of being held up by it', () => {
    const g = arena();
    const b = add(g, 'brute', g.p.x + 8 * T, g.p.y), w = add(g, 'walker', g.p.x + 8 * T - 14, g.p.y);
    const bx = b.x, wx = w.x;
    separate(g);
    expect(wx - w.x).toBeGreaterThan((b.x - bx) * 4);
  });
});
