import { describe, expect, it } from 'vitest';
import { leadPoint } from '../src/ai/crew';
import { CREW, DIFFICULTY, type DifficultyId, MH, MW, T, Tile } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { damageEnemy } from '../src/game/combat';
import { mkEnemy } from '../src/game/enemies';
import { updatePlayer } from '../src/game/player';
import { newGame } from '../src/game/state';
import type { Enemy, Game } from '../src/game/types';
import { update } from '../src/game/update';
import { Input } from '../src/input/input';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

/** Arena centre, in tiles. */
const CX = Math.floor(MW / 2), CY = Math.floor(MH / 2);
const px = (tx: number) => (tx + 0.5) * T;

/**
 * A quiet, controlled arena: a 31×31-tile open square in the middle of Dead City, with one 3×3 building
 * 5 tiles north of the player for cover. No horde, no items, the boss parked out of the way.
 */
function arena(diff: DifficultyId = 'standard', block = true) {
  const level = makeLevel(STAGES[0], true);
  const grid = level.world.grid;
  for (let y = CY - 15; y <= CY + 15; y++) for (let x = CX - 15; x <= CX + 15; x++) grid[y * MW + x] = Tile.Ground;
  if (block) for (let y = CY - 6; y <= CY - 4; y++) for (let x = CX - 1; x <= CX + 1; x++) grid[y * MW + x] = Tile.Building;
  const g = newGame(level, { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY[diff], rng: mulberry32(5), fxRng: mulberry32(6) });
  g.enemies = []; g.items = []; g.spawnT = Infinity;
  g.p.x = px(CX); g.p.y = px(CY);
  g.p.hp = 1e9; // these tests are about where the crew go, not whether you live
  return g;
}

function crewAt(g: Game, tx: number, ty: number, alert = true): Enemy {
  const e = mkEnemy(g.rng, g.diff, 'scav', px(tx), px(ty));
  e.alert = alert;
  g.enemies.push(e);
  return e;
}

/** Step the sim with the player standing still and immortal. */
function run(g: Game, seconds: number, each?: () => void) {
  const input = new Input();
  for (let t = 0; t < seconds; t += 0.05) {
    g.p.hp = 1e9; g.p.inf = 0;
    update(g, input, 0.05);
    each?.();
  }
}

const bearing = (g: Game, e: Enemy) => Math.atan2(e.y - g.p.y, e.x - g.p.x);
const angleGap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

describe('Ash Crew tactics', () => {
  it('lead their shots toward where you are walking, scaled by difficulty', () => {
    const g = arena('standard', false);
    const e = crewAt(g, CX, CY - 7);
    g.p.vx = 150; g.p.vy = 0; // walking east
    expect(leadPoint(g, e, 400, 0).x).toBeCloseTo(g.p.x);
    const half = leadPoint(g, e, 400, 0.5).x - g.p.x, full = leadPoint(g, e, 400, 1).x - g.p.x;
    expect(half).toBeGreaterThan(10);
    expect(full).toBeGreaterThan(half * 1.8);
    expect(DIFFICULTY.beginner.aiLead).toBeLessThan(DIFFICULTY.standard.aiLead);
  });

  it('track your walking velocity, but not your dash (a dash beats a led shot)', () => {
    const g = arena('standard', false);
    const input = new Input();
    input.keys.KeyD = true;
    for (let i = 0; i < 20; i++) updatePlayer(g, input, 0.05);
    expect(g.p.vx).toBeGreaterThan(120);
    const walking = g.p.vx;
    input.keys = { KeyS: true };
    input.dashQueued = true;
    updatePlayer(g, input, 0.05);
    expect(g.p.dashT).toBeGreaterThan(0);
    expect(g.p.vx).toBe(walking);
  });

  it('wait a beat after spotting you before the first shot', () => {
    const g = arena('standard', false);
    const e = crewAt(g, CX + 6, CY);
    e.cd = 0;
    run(g, 0.05);
    expect(e.cd).toBeGreaterThan(DIFFICULTY.standard.aiReact - 0.1);
    expect(g.bullets.filter((b) => b.from === 'enemy')).toHaveLength(0);
  });

  it('duck out of your sight after taking a hit', () => {
    const g = arena();
    // In the open, north-east of the player, a couple of tiles from the building.
    const e = crewAt(g, CX + 3, CY - 6);
    run(g, 0.1);
    expect(g.world.los(e.x, e.y, g.p.x, g.p.y)).toBe(true);
    e.crew.coverCd = 0;
    damageEnemy(g, e, e.max * 0.4, 0);
    let hidden = false;
    run(g, 2, () => { if (!e.dead && e.crew.coverT > 0 && !g.world.los(e.x, e.y, g.p.x, g.p.y)) hidden = true; });
    expect(hidden).toBe(true);
  });

  it('search the spot where they lost you before hunting you down', () => {
    const g = arena('standard', false);
    const e = crewAt(g, CX + 6, CY);
    run(g, 0.2);
    const seen = { x: g.p.x, y: g.p.y };
    // You slip away out of sight, far to the south-west.
    g.p.x = px(CX - 13); g.p.y = px(CY + 13);
    g.world.grid[(CY + 10) * MW + CX - 13] = Tile.Building;
    for (let x = CX - 15; x <= CX - 10; x++) g.world.grid[(CY + 10) * MW + x] = Tile.Building;
    for (let y = CY + 10; y <= CY + 15; y++) g.world.grid[y * MW + CX - 10] = Tile.Building;
    for (let y = CY + 10; y <= CY + 11; y++) g.world.grid[y * MW + CX - 10] = Tile.Ground; // one doorway
    const d0 = Math.hypot(e.x - seen.x, e.y - seen.y);
    run(g, 1);
    expect(e.crew.lostT).toBeGreaterThan(0);
    expect(Math.hypot(e.x - seen.x, e.y - seen.y)).toBeLessThan(d0 - 40);
    expect(e.crew.seenX).toBe(seen.x);
  });

  it('raise the alarm: shooting one wakes the squad around it', () => {
    const g = arena('standard', false);
    g.p.x = px(CX - 14); g.p.y = px(CY - 14);
    for (let y = CY - 15; y <= CY + 15; y++) g.world.grid[y * MW + CX - 8] = Tile.Building; // you're behind a wall
    const a = crewAt(g, CX + 4, CY, false), b = crewAt(g, CX + 6, CY + 2, false), far = crewAt(g, CX + 4, CY + 4 + CREW.callRadius / T, false);
    damageEnemy(g, a, 1, 0);
    run(g, 0.05);
    expect(b.alert).toBe(true);
    expect(far.alert).toBe(false);
  });

  it('flank: with two gunmen on you, they spread out around you (Standard only)', () => {
    for (const diff of ['standard', 'beginner'] as const) {
      const g = arena(diff, false);
      const a = crewAt(g, CX + 6, CY), b = crewAt(g, CX + 7, CY + 1);
      run(g, 5);
      const gap = angleGap(bearing(g, a), bearing(g, b));
      if (diff === 'standard') expect(gap).toBeGreaterThan(1.05); // > 60°
      else expect(a.crew.role === 0 && b.crew.role === 0).toBe(true);
    }
  });

  it('call out what they are doing, without flooding the screen', () => {
    const g = arena('standard', false);
    for (let k = 0; k < 4; k++) crewAt(g, CX + 6, CY - 3 + k * 2);
    run(g, 1);
    const barks = g.popups.filter((u) => u.c === '#ff9b6b');
    expect(barks.length).toBeGreaterThan(0);
    expect(barks.length).toBeLessThanOrEqual(1);
  });
});
