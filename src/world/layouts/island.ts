import { CELL, MH, MW, Tile } from '../../config';
import { type RNG, range, rangeInt } from '../../core/rng';
import type { City, CityOptions } from '../city';
import { BLOCKS_X, BLOCKS_Y, Builder, type Rect, blockRect, inRect } from './common';

/**
 * Delta creek island (Stage 5, Okoro's lab): a ragged coastline 2–6 tiles deep on every side, a lagoon or two
 * flooding inland lots, dense jungle in the open lots, and a timber jetty where the player lands.
 */
export function island(r: RNG, opts: CityOptions): City {
  const b = new Builder(r, opts);
  b.decor.sea = { n: true, s: true, e: true, w: true };

  for (let j = 0; j < BLOCKS_Y; j++)
    for (let i = 0; i < BLOCKS_X; i++) {
      const rect = blockRect(i, j);
      if (b.isGoal(i, j)) b.compound(i, j);
      else if (r() < opts.parkChance + 0.12) b.park(rect, 6, 10, true); // jungle
      else b.plainBlock(rect); // research huts and stores
    }

  // Coast depth along each edge: two sine waves with random phase, clamped to 2–6 tiles
  const coast = () => {
    const p1 = range(r, 0, 6.28), p2 = range(r, 0, 6.28);
    return (t: number) => Math.max(2, Math.min(6, 3.6 + 1.7 * Math.sin(t * 0.19 + p1) + 1 * Math.sin(t * 0.47 + p2)));
  };
  const north = coast(), south = coast(), west = coast(), east = coast();
  const keep: Rect[] = [opts.goal, ...opts.protect.map(([i, j]) => ({ i, j }))].map(({ i, j }) => blockRect(i, j));
  const { x: sx, y: sy } = opts.start;
  keep.push([sx - 2, sy - 2, sx + 2, sy + 2]); // dry land round the landing
  for (let y = 1; y < MH - 1; y++)
    for (let x = 1; x < MW - 1; x++) {
      if (keep.some((k) => inRect(k, x, y))) continue;
      if (y < north(x) || MH - 1 - y < south(x) || x < west(y) || MW - 1 - x < east(y)) b.set(x, y, Tile.Water);
    }

  // Lagoons: an ellipse of water over an inland lot (and a lane of the road round it)
  const inland: [number, number][] = [];
  for (let j = 1; j < BLOCKS_Y - 1; j++)
    for (let i = 1; i < BLOCKS_X - 1; i++)
      if (!b.isProtected(i, j) && Math.max(Math.abs(i - opts.goal.i), Math.abs(j - opts.goal.j)) > 1) inland.push([i, j]);
  for (let n = rangeInt(r, 1, 2); n > 0 && inland.length; n--) {
    const [i, j] = inland.splice(rangeInt(r, 0, inland.length - 1), 1)[0];
    const [x0, y0, x1, y1] = blockRect(i, j);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = range(r, 3.4, 4.6), ry = range(r, 3.2, 4.4);
    b.tryEdit(() => {
      for (let y = y0 - 1; y <= y1 + 1; y++)
        for (let x = x0 - 1; x <= x1 + 1; x++)
          if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) b.set(x, y, Tile.Water);
    });
  }

  // Landing bay east of the start, with a jetty down the middle of the street out to the boat
  const row = Math.floor(sy / CELL) * CELL;
  const bay: Rect = [sx + 3, row - 3, MW - 2, row + 4];
  if (bay[0] < MW - 3) {
    b.fill(bay, Tile.Water);
    b.fill([bay[0], row, MW - 4, row + 1], Tile.Deck);
    b.decor.boats.push({ x: MW - 2.6, y: row + 2.5, rot: range(r, -0.1, 0.1) });
  }

  // The sea took some lots: drop roofs and props that now stand in water
  const wet = (x: number, y: number) => b.get(x, y) === Tile.Water;
  const roofs = b.roofs.filter((o) => !Array.from({ length: o.w * o.h }, (_, k) => wet(o.x + (k % o.w), o.y + Math.floor(k / o.w))).some(Boolean));
  for (const o of b.roofs) if (!roofs.includes(o))
    for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) if (!wet(x, y)) b.set(x, y, Tile.Park); // scrub where it stood
  b.roofs.splice(0, b.roofs.length, ...roofs);
  b.decor.palms.splice(0, b.decor.palms.length, ...b.decor.palms.filter(([x, y]) => !wet(x, y)));
  b.trees.splice(0, b.trees.length, ...b.trees.filter(([x, y]) => !wet(x, y)));

  b.seal();
  return b.city();
}
