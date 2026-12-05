import { CELL, MH, MW, Tile } from '../../config';
import { type RNG, rangeInt } from '../../core/rng';
import type { City, CityOptions } from '../city';
import { BLOCKS_X, BLOCKS_Y, Builder, type Rect, blockRect } from './common';

/**
 * Ibadan (Stage 2; the layout is still called ironworks): pairs of blocks fuse into long factory halls across the road
 * between them, so streets dead-end into T-junctions. Two roads carry rail lines; open lots are crate yards.
 */
export function ironworks(r: RNG, opts: CityOptions): City {
  const b = new Builder(r, opts);
  const halls: Rect[] = [];
  const used = new Set<string>();
  const key = (i: number, j: number) => `${i},${j}`;

  // Decide merges with every lot solid (the worst case), so a hall never cuts the street grid apart.
  for (let j = 0; j < BLOCKS_Y; j++) for (let i = 0; i < BLOCKS_X; i++) if (!b.isGoal(i, j)) b.fill(blockRect(i, j), Tile.Building);
  b.compound(opts.goal.i, opts.goal.j);
  for (let j = 0; j < BLOCKS_Y; j++)
    for (let i = 0; i < BLOCKS_X; i++) {
      if (used.has(key(i, j)) || b.isProtected(i, j) || r() >= 0.5) continue;
      const east = r() < 0.5;
      const [ni, nj] = east ? [i + 1, j] : [i, j + 1];
      if (ni >= BLOCKS_X || nj >= BLOCKS_Y || used.has(key(ni, nj)) || b.isProtected(ni, nj)) continue;
      const [x0, y0, x1, y1] = blockRect(i, j);
      const road: Rect = east ? [ni * CELL, y0, ni * CELL + 1, y1] : [x0, nj * CELL, x1, nj * CELL + 1];
      if (!b.tryEdit(() => b.fill(road, Tile.Building))) continue;
      const [, , bx1, by1] = blockRect(ni, nj);
      halls.push([x0, y0, bx1, by1]);
      used.add(key(i, j)); used.add(key(ni, nj));
    }

  // Now lay the real lots: clear everything but the compound and the fused road strips.
  for (let j = 0; j < BLOCKS_Y; j++) for (let i = 0; i < BLOCKS_X; i++) if (!b.isGoal(i, j)) b.fill(blockRect(i, j), Tile.Ground);
  for (const [x0, y0, x1, y1] of halls) {
    const wide = x1 - x0 > y1 - y0;
    // Inset the long sides by 0–1 tile (a loading apron), keep the ends flush
    const hall: Rect = wide ? [x0, y0 + rangeInt(r, 0, 1), x1, y1 - rangeInt(r, 0, 1)] : [x0 + rangeInt(r, 0, 1), y0, x1 - rangeInt(r, 0, 1), y1];
    b.fill([x0, y0, x1, y1], Tile.Ground);
    b.fill(hall, Tile.Building);
    // Sometimes a loading lane runs the length of the hall, splitting it in two
    if (r() < 0.35) {
      const [hx0, hy0, hx1, hy1] = hall;
      if (wide) { const y = (hy0 + hy1) >> 1; for (let x = hx0; x <= hx1; x++) b.set(x, y, Tile.Ground); }
      else { const x = (hx0 + hx1) >> 1; for (let y = hy0; y <= hy1; y++) b.set(x, y, Tile.Ground); }
    }
    b.roofsFor(hall);
  }
  for (let j = 0; j < BLOCKS_Y; j++)
    for (let i = 0; i < BLOCKS_X; i++) {
      if (b.isGoal(i, j) || used.has(key(i, j))) continue;
      const rect = blockRect(i, j);
      if (r() < opts.parkChance + 0.08) b.park(rect, 4, 7); // crate yard
      else b.plainBlock(rect);
    }

  // Rail lines down one avenue and along one street; drawn only where the road is still open.
  const ri = rangeInt(r, 1, BLOCKS_X - 1), rj = rangeInt(r, 1, BLOCKS_Y - 1);
  b.decor.rails.push([ri * CELL, 1, ri * CELL + 1, MH - 2], [1, rj * CELL, MW - 2, rj * CELL + 1]);

  b.seal();
  return b.city();
}
