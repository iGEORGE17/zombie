import { describe, expect, it } from 'vitest';
import { DIFFICULTY, MH, MW, T, Tile } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { mkEnemy } from '../src/game/enemies';
import { updatePlayer } from '../src/game/player';
import { newGame } from '../src/game/state';
import { Input } from '../src/input/input';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

const CX = Math.floor(MW / 2), CY = Math.floor(MH / 2);

/** You in the middle of an open square with one walker `dx` tiles east (optionally behind a wall). */
function setup(dx: number, wall = false) {
  const level = makeLevel(STAGES[0], true), grid = level.world.grid;
  for (let y = CY - 10; y <= CY + 10; y++) for (let x = CX - 10; x <= CX + 10; x++) grid[y * MW + x] = Tile.Ground;
  if (wall) for (let y = CY - 3; y <= CY + 3; y++) grid[y * MW + CX + 2] = Tile.Building;
  const g = newGame(level, { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY.standard, rng: mulberry32(3), fxRng: mulberry32(4) });
  g.items = []; g.p.x = (CX + 0.5) * T; g.p.y = (CY + 0.5) * T;
  g.enemies = [mkEnemy(g.rng, g.diff, 'walker', g.p.x + dx * T, g.p.y)];
  return g;
}
const shots = (g: ReturnType<typeof setup>) => g.bullets.filter((b) => b.from === 'player').length;

describe('touch auto-fire', () => {
  it('shoots the nearest enemy in sight without any fire input', () => {
    const g = setup(5), input = new Input();
    input.touchMode = true;
    updatePlayer(g, input, 0.05);
    expect(shots(g)).toBeGreaterThan(0);
  });

  it('holds fire when nothing is in sight (no rounds wasted on walls)', () => {
    const g = setup(5, true), input = new Input();
    input.touchMode = true;
    for (let i = 0; i < 10; i++) updatePlayer(g, input, 0.05);
    expect(shots(g)).toBe(0);
  });

  it('never fires on its own with mouse and keyboard', () => {
    const g = setup(5), input = new Input();
    for (let i = 0; i < 10; i++) updatePlayer(g, input, 0.05);
    expect(shots(g)).toBe(0);
  });

  it('out of rounds, only swings the bat once the target is within reach', () => {
    const far = setup(5), input = new Input();
    input.touchMode = true;
    far.p.ammo = 0;
    updatePlayer(far, input, 0.05);
    expect(far.p.swing).toBe(0);
    const near = setup(1.2);
    near.p.ammo = 0;
    updatePlayer(near, input, 0.05);
    expect(near.p.swing).toBeGreaterThan(0);
  });
});
