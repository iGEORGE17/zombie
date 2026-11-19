import { CELL, MH, MW, Tile } from '../../config';
import { type RNG, range, rangeInt } from '../../core/rng';
import type { City, CityDecor, CityOptions, Roof } from '../city';
import { isSolid } from '../world';

export const emptyDecor = (): CityDecor => ({ rails: [], palms: [], boats: [], gates: [], sea: { n: false, s: false, e: false, w: false } });

/** Inclusive tile rect [x0, y0, x1, y1]. */
export type Rect = [number, number, number, number];

/** City blocks across and down (the last row and column are clipped by the border). */
export const BLOCKS_X = Math.ceil((MW - 3) / CELL);
export const BLOCKS_Y = Math.ceil((MH - 3) / CELL);

/** Tile rect of block [i, j]: the 7×7 lot between the roads. */
export function blockRect(i: number, j: number): Rect {
  const x0 = i * CELL + 2, y0 = j * CELL + 2;
  return [x0, y0, Math.min(x0 + 6, MW - 2), Math.min(y0 + 6, MH - 2)];
}

export const inRect = ([x0, y0, x1, y1]: Rect, x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

/**
 * Shared toolkit for the stage layouts: a bordered grid plus roof/prop bookkeeping,
 * and reachability guards so no generator can strand a tile the player needs.
 */
export class Builder {
  readonly grid = new Uint8Array(MW * MH);
  readonly roofs: Roof[] = [];
  readonly trees: [number, number][] = [];
  readonly decor = emptyDecor();
  /** Building tiles already covered by a roof. */
  private readonly roofed = new Uint8Array(MW * MH);
  private readonly seen = new Uint8Array(MW * MH);
  private readonly queue = new Int32Array(MW * MH);

  constructor(readonly r: RNG, readonly opts: CityOptions) {
    for (let y = 0; y < MH; y++)
      for (let x = 0; x < MW; x++)
        this.grid[y * MW + x] = x === 0 || y === 0 || x === MW - 1 || y === MH - 1 ? Tile.Wall : Tile.Ground;
  }

  get(x: number, y: number) {
    return x < 0 || y < 0 || x >= MW || y >= MH ? Tile.Wall : this.grid[y * MW + x];
  }
  /** Writes inside the border only. */
  set(x: number, y: number, v: number) {
    if (x > 0 && y > 0 && x < MW - 1 && y < MH - 1) this.grid[y * MW + x] = v;
  }
  fill([x0, y0, x1, y1]: Rect, v: number) {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) this.set(x, y, v);
  }

  isGoal(i: number, j: number) {
    return i === this.opts.goal.i && j === this.opts.goal.j;
  }
  /** The goal and the piece blocks keep their own content. */
  isProtected(i: number, j: number) {
    return this.isGoal(i, j) || this.opts.protect.some(([pi, pj]) => pi === i && pj === j);
  }

  /** A roof over a building rect, with 1–3 rooftop AC units (none on slivers). `shade` matches pieces of one building. */
  roof(x: number, y: number, w: number, h: number, tint?: number, shade?: number) {
    if (w < 1 || h < 1) return;
    const ac: Roof['ac'] = [];
    if (tint === undefined && w * h >= 6) {
      const n = rangeInt(this.r, 1, w * h >= 12 ? 3 : 1);
      for (let k = 0; k < n; k++) ac.push([range(this.r, 0.15, 0.7), range(this.r, 0.15, 0.7), range(this.r, 0.12, 0.22)]);
    }
    this.roofs.push({ x, y, w, h, ac, s: shade ?? this.r(), ...(tint === undefined ? {} : { tint }) });
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) this.roofed[yy * MW + xx] = 1;
  }

  /** Roof every unroofed Building tile in `rect` with as few rectangles as a greedy scan finds, all one shade. */
  roofsFor([x0, y0, x1, y1]: Rect) {
    const shade = this.r();
    const free = (x: number, y: number) => this.get(x, y) === Tile.Building && !this.roofed[y * MW + x];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (!free(x, y)) continue;
        let w = 1;
        while (x + w <= x1 && free(x + w, y)) w++;
        let h = 1;
        while (y + h <= y1 && Array.from({ length: w }, (_, k) => free(x + k, y + h)).every(Boolean)) h++;
        this.roof(x, y, w, h, undefined, shade);
      }
  }

  /** The goal compound: open floor with a solid post on each corner (same as Dead City). */
  compound(i: number, j: number) {
    const [x0, y0, x1, y1] = blockRect(i, j);
    this.fill([x0, y0, x1, y1], Tile.Compound);
    for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) {
      this.set(cx, cy, Tile.Building);
      this.roofs.push({ x: cx, y: cy, w: 1, h: 1, s: 0.2, ac: [] });
      this.roofed[cy * MW + cx] = 1;
    }
  }

  /** Park / yard tiles with `n` solid props scattered inside. `palms` draws them as trees on any stage. */
  park([x0, y0, x1, y1]: Rect, nMin: number, nMax: number, palms = false) {
    this.fill([x0, y0, x1, y1], Tile.Park);
    const n = rangeInt(this.r, nMin, nMax);
    for (let k = 0; k < n; k++) {
      const tx = rangeInt(this.r, x0 + 1, x1 - 1), ty = rangeInt(this.r, y0 + 1, y1 - 1);
      if (this.get(tx, ty) === Tile.Tree) continue;
      this.set(tx, ty, Tile.Tree);
      (palms ? this.decor.palms : this.trees).push([tx, ty]);
    }
  }

  /** A Dead City style block: one building inset 0–1 tiles, sometimes split by an alley. */
  plainBlock([x0, y0, x1, y1]: Rect, alleyChance = this.opts.alleyChance) {
    const r = this.r;
    const ix0 = x0 + rangeInt(r, 0, 1), iy0 = y0 + rangeInt(r, 0, 1);
    const ix1 = x1 - rangeInt(r, 0, 1), iy1 = y1 - rangeInt(r, 0, 1);
    this.fill([ix0, iy0, ix1, iy1], Tile.Building);
    if (r() < alleyChance && ix1 - ix0 >= 4 && iy1 - iy0 >= 4) {
      if (r() < 0.5) {
        const ax = rangeInt(r, ix0 + 2, ix1 - 2);
        for (let y = iy0; y <= iy1; y++) this.set(ax, y, Tile.Ground);
      } else {
        const ay = rangeInt(r, iy0 + 2, iy1 - 2);
        for (let x = ix0; x <= ix1; x++) this.set(x, ay, Tile.Ground);
      }
    }
    this.roofsFor([ix0, iy0, ix1, iy1]);
  }

  /** Flood fill from the start tile over walkable tiles; returns how many it reached. */
  private flood() {
    const { grid, seen, queue: q } = this;
    seen.fill(0);
    const s = this.opts.start.y * MW + this.opts.start.x;
    if (isSolid(grid[s])) return 0;
    seen[s] = 1; q[0] = s;
    let head = 0, tail = 1;
    while (head < tail) {
      const c = q[head++];
      for (const n of [c - 1, c + 1, c - MW, c + MW])
        if (!seen[n] && !isSolid(grid[n])) { seen[n] = 1; q[tail++] = n; }
    }
    return tail;
  }

  private stranded() {
    let walk = 0;
    for (let i = 0; i < this.grid.length; i++) if (!isSolid(this.grid[i])) walk++;
    return walk - this.flood();
  }

  /** Is the tile reachable from the start right now? */
  reaches(x: number, y: number) {
    this.flood();
    return this.seen[y * MW + x] === 1;
  }

  /** Apply a grid edit only if it strands no tile that was reachable before; returns whether it stuck. */
  tryEdit(edit: () => void): boolean {
    const before = this.stranded(), snap = this.grid.slice();
    edit();
    if (this.stranded() <= before) return true;
    this.grid.set(snap);
    return false;
  }

  /** Fill every walkable tile the start can't reach: water by the sea, props in parks, else building. */
  seal() {
    this.flood();
    const { grid, seen } = this;
    const pocket: number[] = [];
    for (let i = 0; i < grid.length; i++) if (!isSolid(grid[i]) && !seen[i]) pocket.push(i);
    for (const i of pocket) {
      const x = i % MW, y = (i / MW) | 0;
      const wet = [i - 1, i + 1, i - MW, i + MW].some((n) => grid[n] === Tile.Water);
      if (wet || grid[i] === Tile.Deck) grid[i] = Tile.Water;
      else if (grid[i] === Tile.Park) { grid[i] = Tile.Tree; this.trees.push([x, y]); }
      else { grid[i] = Tile.Building; this.roofs.push({ x, y, w: 1, h: 1, s: 0.3, ac: [] }); this.roofed[i] = 1; }
    }
  }

  city(): City {
    return { grid: this.grid, roofs: this.roofs, trees: this.trees, decor: this.decor };
  }
}
