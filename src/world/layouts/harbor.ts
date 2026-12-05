import { CELL, MH, MW, Tile } from '../../config';
import { type RNG, range, rangeInt } from '../../core/rng';
import type { City, CityOptions } from '../city';
import { BLOCKS_X, BLOCKS_Y, Builder, type Rect, blockRect } from './common';

/** Container hues: rust, navy, orange, green, ochre, teal. */
const CONTAINER_HUES = [8, 214, 26, 140, 44, 186];

/**
 * Calabar Port (Stage 4): open sea along the east and south edges, timber piers out to the goal pier,
 * dock basins cut into the quay, and container yards with one-tile aisles.
 */
export function harbor(r: RNG, opts: CityOptions): City {
  const b = new Builder(r, opts);
  const seaX = (BLOCKS_X - 1) * CELL; // the last avenue and everything east of it
  b.decor.sea.e = true;
  b.decor.sea.s = true;

  // Land lots first (the sea column is overwritten below)
  for (let j = 0; j < BLOCKS_Y; j++)
    for (let i = 0; i < BLOCKS_X - 1; i++) {
      const rect = blockRect(i, j);
      if (b.isGoal(i, j)) { b.compound(i, j); continue; }
      const roll = r();
      if (roll < opts.parkChance) b.park(rect, 3, 6); // open lot with crate stacks
      else if (roll < 0.68) containers(b, rect);
      else b.plainBlock(rect); // warehouse
    }

  b.fill([seaX, 1, MW - 2, MH - 2], Tile.Water);
  b.fill([1, MH - 2, MW - 2, MH - 2], Tile.Water); // the southern quay edge
  const { i: gi, j: gj } = opts.goal;
  if (gi === BLOCKS_X - 1) {
    // The goal pier: a deck ring round the compound, joined to the quay by the streets either side
    const [, y0, , y1] = blockRect(gi, gj);
    b.fill([seaX, y0 - 2, MW - 2, y0 - 1], Tile.Deck);
    b.fill([seaX, y1 + 1, MW - 2, Math.min(y1 + 2, MH - 3)], Tile.Deck);
    b.fill([seaX, y0, seaX + 1, y1], Tile.Deck);
    b.compound(gi, gj);
  }
  // Jetties off the other streets, some with a boat tied up at the end
  for (let j = 1; j < BLOCKS_Y; j++) {
    const y = j * CELL;
    if (b.get(seaX, y) !== Tile.Water || r() < 0.35) continue;
    const end = Math.min(MW - 3, seaX + rangeInt(r, 3, 6));
    b.fill([seaX, y, end, y + 1], Tile.Deck);
    if (r() < 0.7) b.decor.boats.push({ x: end + 1.6, y: y + (r() < 0.5 ? -0.4 : 2.4), rot: range(r, -0.15, 0.15) });
  }
  // One or two dock basins flooding a quayside lot
  const quay = Array.from({ length: BLOCKS_Y }, (_, j) => j).filter((j) => !b.isProtected(BLOCKS_X - 2, j) && Math.abs(j - gj) > 1);
  for (let n = rangeInt(r, 1, 2); n > 0 && quay.length; n--) {
    const j = quay.splice(rangeInt(r, 0, quay.length - 1), 1)[0];
    const basin = blockRect(BLOCKS_X - 2, j);
    const [x0, y0, x1, y1] = basin;
    if (b.tryEdit(() => b.fill(basin, Tile.Water))) {
      b.roofs.splice(0, b.roofs.length, ...b.roofs.filter((o) => !overlaps(o, basin)));
      b.trees.splice(0, b.trees.length, ...b.trees.filter(([x, y]) => !(x >= basin[0] && x <= basin[2] && y >= basin[1] && y <= basin[3])));
      if (r() < 0.8) b.decor.boats.push({ x: (x0 + x1) / 2 + 1, y: (y0 + y1) / 2 + 0.5, rot: Math.PI / 2 + range(r, -0.2, 0.2) });
    }
  }
  // Anything left on the water (roofs, props of lots the sea took) goes
  const wet = (x: number, y: number) => b.get(x, y) === Tile.Water || b.get(x, y) === Tile.Deck;
  b.roofs.splice(0, b.roofs.length, ...b.roofs.filter((o) => !wet(o.x, o.y)));
  b.trees.splice(0, b.trees.length, ...b.trees.filter(([x, y]) => !wet(x, y)));

  b.seal();
  return b.city();
}

const overlaps = (o: { x: number; y: number; w: number; h: number }, [x0, y0, x1, y1]: Rect) =>
  o.x <= x1 && o.x + o.w - 1 >= x0 && o.y <= y1 && o.y + o.h - 1 >= y0;

/** Rows of 1-wide shipping containers, 2–3 tiles long, with a one-tile aisle between rows. */
function containers(b: Builder, [x0, y0, x1, y1]: Rect) {
  const r = b.r, upright = r() < 0.5;
  const [a0, a1, l0, l1] = upright ? [x0, x1, y0, y1] : [y0, y1, x0, x1];
  for (let a = a0 + rangeInt(r, 0, 1); a <= a1; a += 2) {
    let l = l0 + rangeInt(r, 0, 1);
    while (l <= l1) {
      const len = Math.min(rangeInt(r, 2, 3), l1 - l + 1);
      if (len >= 2 && r() < 0.85) {
        const rect: Rect = upright ? [a, l, a, l + len - 1] : [l, a, l + len - 1, a];
        b.fill(rect, Tile.Building);
        b.roof(rect[0], rect[1], rect[2] - rect[0] + 1, rect[3] - rect[1] + 1, CONTAINER_HUES[rangeInt(r, 0, CONTAINER_HUES.length - 1)]);
      }
      l += len + 1;
    }
  }
}
