import { CELL, MH, MW, Tile } from '../../config';
import { type RNG, rangeInt } from '../../core/rng';
import type { City, CityOptions } from '../city';
import { isRoad, isSolid } from '../world';
import { BLOCKS_X, BLOCKS_Y, Builder, type Rect, blockRect, inRect } from './common';

/** Door side of a hospital wing: 0 north, 1 east, 2 south, 3 west. */
type Side = 0 | 1 | 2 | 3;

/**
 * Hospital campus (Stage 3, Kano Countryside): hospital wings built around courtyards, a chain-link quarantine
 * zone around the isolation wing with two open checkpoints, and barricades that close off streets.
 */
export function campus(r: RNG, opts: CityOptions): City {
  const b = new Builder(r, opts);
  const { i: gi, j: gj } = opts.goal;
  const zi0 = Math.max(0, gi - 1), zi1 = Math.min(BLOCKS_X - 1, gi + 1);
  const zj0 = Math.max(0, gj - 1), zj1 = Math.min(BLOCKS_Y - 1, gj + 1);
  const inZone = (i: number, j: number) => i >= zi0 && i <= zi1 && j >= zj0 && j <= zj1;

  for (let j = 0; j < BLOCKS_Y; j++)
    for (let i = 0; i < BLOCKS_X; i++) {
      const rect = blockRect(i, j);
      if (b.isGoal(i, j)) { b.compound(i, j); continue; }
      // Wings inside the zone open toward the isolation wing; elsewhere any side
      const toward: Side = Math.abs(gi - i) >= Math.abs(gj - j) ? (gi > i ? 1 : 3) : gj > j ? 2 : 0;
      const side = (inZone(i, j) ? toward : rangeInt(r, 0, 3)) as Side;
      const roll = r();
      if (roll < opts.parkChance) b.park(rect, 2, 4); // garden
      else if (roll < 0.82) wing(b, rect, side);
      else b.plainBlock(rect);
    }

  // Quarantine perimeter: a fence along the inner lane of the ring road round the zone (no side on the
  // map border). Streets crossing into the zone are the checkpoints; two stay open, the rest are fenced.
  const [zx0, zy0] = blockRect(zi0, zj0), [, , zx1, zy1] = blockRect(zi1, zj1);
  const Z: Rect = [zi0 === 0 ? 1 : zx0 - 1, zj0 === 0 ? 1 : zy0 - 1, zi1 === BLOCKS_X - 1 ? MW - 2 : zx1 + 1, zj1 === BLOCKS_Y - 1 ? MH - 2 : zy1 + 1];
  const on = { n: zj0 > 0, s: zj1 < BLOCKS_Y - 1, w: zi0 > 0, e: zi1 < BLOCKS_X - 1 };
  const line: [number, number][] = [];
  const crossings: [number, number][][] = [];
  const side = (tiles: [number, number][], inward: [number, number], across: (t: [number, number]) => number) => {
    let run: [number, number][] = [];
    for (const t of tiles) {
      line.push(t);
      const [ix, iy] = [t[0] + inward[0], t[1] + inward[1]];
      // A crossing: the street runs on into the zone (and this isn't a corner of the ring)
      const cross = across(t) % CELL < 2 && isRoad(ix, iy) && !isSolid(b.get(ix, iy)) && inRect([Z[0] + 1, Z[1] + 1, Z[2] - 1, Z[3] - 1], ix, iy);
      if (cross) run.push(t);
      else if (run.length) { crossings.push(run); run = []; }
    }
    if (run.length) crossings.push(run);
  };
  const xs = Array.from({ length: Z[2] - Z[0] + 1 }, (_, k) => Z[0] + k), ys = Array.from({ length: Z[3] - Z[1] + 1 }, (_, k) => Z[1] + k);
  if (on.n) side(xs.map((x) => [x, Z[1]]), [0, 1], ([x]) => x);
  if (on.s) side(xs.map((x) => [x, Z[3]]), [0, -1], ([x]) => x);
  if (on.w) side(ys.map((y) => [Z[0], y]), [1, 0], ([, y]) => y);
  if (on.e) side(ys.map((y) => [Z[2], y]), [-1, 0], ([, y]) => y);
  const gates = new Set<[number, number][]>();
  while (gates.size < Math.min(2, crossings.length)) gates.add(crossings[rangeInt(r, 0, crossings.length - 1)]);
  const open = new Set([...gates].flat().map(([x, y]) => y * MW + x));
  for (const [x, y] of line) if (!open.has(y * MW + x) && !isSolid(b.get(x, y)) && b.get(x, y) !== Tile.Compound) b.set(x, y, Tile.Fence);
  // Belt and braces: if the gates somehow don't lead in, open every crossing.
  const [gx0, gy0] = blockRect(gi, gj);
  if (!b.reaches(gx0 + 3, gy0 + 3)) for (const c of crossings) { for (const [x, y] of c) b.set(x, y, Tile.Ground); gates.add(c); }
  for (const g of gates) {
    const gxs = g.map((t) => t[0]), gys = g.map((t) => t[1]);
    b.decor.gates.push([Math.min(...gxs), Math.min(...gys), Math.max(...gxs), Math.max(...gys)]);
  }
  // Anything walled off outside the fence by it gets sealed at the end; the zone itself must not be.

  // Street barricades outside the zone, each kept only if it strands nothing.
  const zone = (x: number, y: number) => inRect([Z[0] - 3, Z[1] - 3, Z[2] + 3, Z[3] + 3], x, y);
  for (let j = 0; j < BLOCKS_Y; j++)
    for (let i = 0; i < BLOCKS_X; i++) {
      const [x0, y0, x1, y1] = blockRect(i, j);
      // The avenue east of this block and the street south of it
      const segs: { across: Rect; ok: boolean }[] = [
        { across: [(i + 1) * CELL, (y0 + y1) >> 1, (i + 1) * CELL + 1, (y0 + y1) >> 1], ok: i + 1 < BLOCKS_X },
        { across: [(x0 + x1) >> 1, (j + 1) * CELL, (x0 + x1) >> 1, (j + 1) * CELL + 1], ok: j + 1 < BLOCKS_Y },
      ];
      for (const { across, ok } of segs) {
        if (!ok || zone(across[0], across[1]) || r() >= 0.24) continue;
        const half = r() < 0.3; // a single barrier that narrows the road instead of closing it
        const rect: Rect = half ? [across[0], across[1], across[0], across[1]] : across;
        b.tryEdit(() => b.fill(rect, Tile.Fence));
      }
    }

  b.seal();
  return b.city();
}

/** A ring-shaped wing round a courtyard, with a two-tile-deep doorway on one side. */
function wing(b: Builder, [x0, y0, x1, y1]: Rect, side: Side) {
  const r = b.r;
  const ox0 = x0 + rangeInt(r, 0, 1), oy0 = y0 + rangeInt(r, 0, 1), ox1 = x1 - rangeInt(r, 0, 1), oy1 = y1 - rangeInt(r, 0, 1);
  if (ox1 - ox0 < 4 || oy1 - oy0 < 4) { b.plainBlock([x0, y0, x1, y1]); return; }
  const inner: Rect = [ox0 + 2, oy0 + 2, ox1 - 2, oy1 - 2];
  b.fill([ox0, oy0, ox1, oy1], Tile.Building);
  b.fill(inner, Tile.Park);
  const mx = (ox0 + ox1) >> 1, my = (oy0 + oy1) >> 1;
  const door: Rect = [[mx, oy0, mx, oy0 + 1], [ox1 - 1, my, ox1, my], [mx, oy1 - 1, mx, oy1], [ox0, my, ox0 + 1, my]][side] as Rect;
  b.fill(door, Tile.Ground);
  // A lone tree in a big enough courtyard, kept off the doorway's line
  if (inner[2] - inner[0] >= 2 && inner[3] - inner[1] >= 2 && r() < 0.5) {
    const tx = side % 2 === 0 ? inner[0] : mx, ty = side % 2 === 0 ? my : inner[1];
    b.set(tx, ty, Tile.Tree);
    b.trees.push([tx, ty]);
  }
  b.roofsFor([ox0, oy0, ox1, oy1]);
}
