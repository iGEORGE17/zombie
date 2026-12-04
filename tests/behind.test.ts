import { describe, expect, it } from 'vitest';
import { DIFFICULTY, MH, MW, T, Tile } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { mkEnemy } from '../src/game/enemies';
import { AHEAD_CONE, pickAhead, updatePlayer } from '../src/game/player';
import { newGame } from '../src/game/state';
import type { Game } from '../src/game/types';
import { Input } from '../src/input/input';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

const CX = Math.floor(MW / 2), CY = Math.floor(MH / 2);

/** Open square, no horde, survivor in the middle. */
function arena(): Game {
  const level = makeLevel(STAGES[0], true);
  for (let y = CY - 12; y <= CY + 12; y++) for (let x = CX - 12; x <= CX + 12; x++) level.world.grid[y * MW + x] = Tile.Ground;
  const g = newGame(level, { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY.standard, rng: mulberry32(3), fxRng: mulberry32(4) });
  g.enemies = []; g.items = []; g.spawnT = Infinity;
  g.p.x = (CX + 0.5) * T; g.p.y = (CY + 0.5) * T;
  return g;
}
const behind = (yaw: number) => { const i = new Input(); i.behind = true; i.yaw = yaw; return i; };

describe('Behind-the-shoulder controls', () => {
  it('W walks along your facing and D strafes to its right', () => {
    const i = behind(Math.PI / 2); // facing south (down the map)
    i.keys.KeyW = true;
    let m = i.move();
    expect(m.x).toBeCloseTo(0, 6); expect(m.y).toBeCloseTo(1, 6);
    i.keys = { KeyD: true };
    m = i.move();
    expect(m.x).toBeCloseTo(-1, 6); expect(m.y).toBeCloseTo(0, 6); // facing south, your right is west
  });

  it('the overhead view keeps screen-relative keys', () => {
    const i = new Input(); i.yaw = Math.PI / 2; i.keys.KeyW = true;
    const m = i.move();
    expect(m.x).toBeCloseTo(0, 6); expect(m.y).toBeCloseTo(-1, 6);
  });

  it('auto-aim locks the enemy ahead, not a nearer one behind you', () => {
    const g = arena(), p = g.p;
    const ahead = mkEnemy(g.rng, g.diff, 'walker', p.x + 6 * T, p.y + 0.5 * T);
    const back = mkEnemy(g.rng, g.diff, 'walker', p.x - 2 * T, p.y);
    g.enemies.push(ahead, back);
    expect(pickAhead(g, 0)).toBe(ahead);
    updatePlayer(g, behind(0), 0.016);
    expect(p.target).toBe(ahead);
    expect(Math.abs(p.ang - Math.atan2(ahead.y - p.y, ahead.x - p.x))).toBeLessThan(1e-9);
  });

  it('with nobody in the cone you shoot straight where you look', () => {
    const g = arena(), p = g.p;
    g.enemies.push(mkEnemy(g.rng, g.diff, 'walker', p.x + Math.cos(AHEAD_CONE + 0.6) * 5 * T, p.y + Math.sin(AHEAD_CONE + 0.6) * 5 * T));
    updatePlayer(g, behind(0.3 - 0.3), 0.016);
    expect(p.target).toBeNull();
    expect(p.ang).toBeCloseTo(0, 9);
  });

  it('on touch the view swings toward the locked enemy', () => {
    const g = arena(), p = g.p, i = behind(0);
    i.touchMode = true;
    g.enemies.push(mkEnemy(g.rng, g.diff, 'walker', p.x, p.y + 5 * T)); // due south
    for (let k = 0; k < 60; k++) { g.enemies[0].x = p.x; g.enemies[0].y = p.y + 5 * T; updatePlayer(g, i, 0.05); }
    expect(i.yaw).toBeCloseTo(Math.PI / 2, 1);
  });
});
