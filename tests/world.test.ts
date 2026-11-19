import { describe, expect, it } from 'vitest';
import { FlowField } from '../src/ai/flowfield';
import { MH, MW, T, Tile } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { STAGES, compoundCentre, pieceArea, startPos } from '../src/stages';
import type { StageDef } from '../src/stages';
import { buildCity } from '../src/world/city';
import { cityOptions } from '../src/world/level';
import { World, isRoad, isSolid } from '../src/world/world';

const city = (s: StageDef, seed = s.seed) => buildCity(mulberry32(seed), cityOptions(s));
const world = (s: StageDef, seed = s.seed) => new World(city(s, seed));

describe('city generation', () => {
  it('Dead City is unchanged by the stage system (same map as the single-stage game)', async () => {
    const c = city(STAGES[0]);
    const json = new TextEncoder().encode(JSON.stringify(c.roofs) + JSON.stringify(c.trees));
    const bytes = new Uint8Array(c.grid.length + json.length);
    bytes.set(c.grid); bytes.set(json, c.grid.length);
    const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(h).toBe('bde29bd60992bae81944290556f5c6ad21b5fb349afc8321db5c97a9eb5f8674');
  });

  it.each(STAGES.map((s) => [s.name, s] as const))('%s is deterministic and has a solid border', (_, s) => {
    const w = world(s);
    expect(w.grid).toEqual(world(s).grid);
    for (let x = 0; x < MW; x++) expect(isSolid(w.tileAt(x, 0)) && isSolid(w.tileAt(x, MH - 1))).toBe(true);
    for (let y = 0; y < MH; y++) expect(isSolid(w.tileAt(0, y)) && isSolid(w.tileAt(MW - 1, y))).toBe(true);
  });

  it('stages look different (different maps)', () => {
    expect(world(STAGES[0]).grid).not.toEqual(world(STAGES[1]).grid);
  });
});

describe('stage layouts', () => {
  const count = (s: StageDef, pred: (t: number, x: number, y: number) => boolean, seed = s.seed) => {
    const w = world(s, seed);
    let n = 0;
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) if (pred(w.tileAt(x, y), x, y)) n++;
    return n;
  };
  const openRoad = (t: number, x: number, y: number) => t === Tile.Ground && isRoad(x, y);
  const byLayout = (l: StageDef['layout']) => STAGES.find((s) => s.layout === l)!;
  const seeds = [undefined, 3, 7, 21];

  it('every stage uses its own layout', () => {
    expect(STAGES.map((s) => s.layout)).toEqual(['downtown', 'ironworks', 'campus', 'harbor', 'island']);
  });

  it.each(seeds)('Ironworks fuses blocks into halls across the streets (seed %s)', (seed) => {
    const s = byLayout('ironworks');
    const overRoad = (t: number, x: number, y: number) => t === Tile.Building && isRoad(x, y);
    expect(count(STAGES[0], overRoad)).toBe(0);
    expect(count(s, overRoad, seed ?? s.seed)).toBeGreaterThan(5 * 12); // at least five halls' worth
    expect(count(s, openRoad, seed ?? s.seed)).toBeLessThan(count(STAGES[0], openRoad));
  });

  it.each(seeds)('Quarantine Ward has a fenced zone and street barricades (seed %s)', (seed) => {
    const s = byLayout('campus');
    expect(count(s, (t) => t === Tile.Fence, seed ?? s.seed)).toBeGreaterThan(20);
    expect(world(s, seed ?? s.seed).city.decor.gates.length).toBe(2);
  });

  it.each(seeds)('Harbor Docks has sea to the east and timber piers (seed %s)', (seed) => {
    const s = byLayout('harbor');
    const w = world(s, seed ?? s.seed);
    expect(count(s, (t) => t === Tile.Deck, seed ?? s.seed)).toBeGreaterThan(20);
    for (let y = 1; y < 15; y++) expect(w.tileAt(MW - 2, y)).toBe(Tile.Water);
  });

  it.each(seeds)("Okoro's island has water along all four coasts (seed %s)", (seed) => {
    const w = world(byLayout('island'), seed ?? byLayout('island').seed);
    const wet = (pts: [number, number][]) => pts.filter(([x, y]) => w.tileAt(x, y) === Tile.Water).length;
    const xs = Array.from({ length: MW - 2 }, (_, k) => k + 1), ys = Array.from({ length: MH - 2 }, (_, k) => k + 1);
    expect(wet(xs.map((x) => [x, 1]))).toBeGreaterThan(MW / 2);
    expect(wet(xs.map((x) => [x, MH - 2]))).toBeGreaterThan(MW / 2);
    expect(wet(ys.map((y) => [1, y]))).toBeGreaterThan(MH / 2);
    expect(wet(ys.map((y) => [MW - 2, y]))).toBeGreaterThan(MH / 2);
  });

  it('water and fences stop bodies but not sight or bullets; buildings stop both', () => {
    const s = byLayout('harbor');
    const w = world(s);
    // Find a quay tile with open water to the east
    let qx = -1, qy = -1;
    for (let y = 1; y < MH - 1 && qx < 0; y++)
      for (let x = 1; x < MW - 4; x++)
        if (!isSolid(w.tileAt(x, y)) && [1, 2, 3].every((k) => w.tileAt(x + k, y) === Tile.Water)) { qx = x; qy = y; break; }
    expect(qx).toBeGreaterThan(0);
    const [px, py] = [(qx + 0.5) * T, (qy + 0.5) * T];
    expect(w.los(px, py, px + 3 * T, py)).toBe(true);
    expect(w.opaquePx(px + 2 * T, py)).toBe(false);
    const body = { x: px, y: py, r: 11 };
    for (let k = 0; k < 40; k++) w.move(body, 4, 0);
    expect(body.x).toBeLessThan((qx + 1) * T);
    // A building blocks sight
    const b = w.grid.indexOf(Tile.Building), bx = b % MW, by = (b / MW) | 0;
    expect(w.opaquePx((bx + 0.5) * T, (by + 0.5) * T)).toBe(true);
  });
});

describe.each(STAGES.map((s) => [s.name, s] as const))('%s layout', (_, s) => {
  it('starts on a road and puts its pieces outside the start and goal blocks', () => {
    expect(isRoad(s.start.x, s.start.y)).toBe(true);
    for (const pc of s.pieces) expect(pc.cell).not.toEqual([s.goal.i, s.goal.j]);
    expect(s.pieces).toHaveLength(3);
  });

  // Checked over many seeds so the layout rules hold even if a stage's seed changes.
  const seeds = [s.seed, ...Array.from({ length: 40 }, (_, i) => i + 1)];
  it.each(seeds)('seed %i: start walkable, compound reachable, every walkable tile in each piece block reachable', (seed) => {
    const w = world(s, seed);
    const f = new FlowField();
    const st = startPos(s);
    f.compute(w.grid, st.x, st.y);
    expect(w.solidPx(st.x, st.y)).toBe(false);
    const c = compoundCentre(s);
    expect(f.at(c.x, c.y)).toBeGreaterThan(0);
    const stranded: string[] = [];
    for (const pc of s.pieces) {
      const [x0, y0, x1, y1] = pieceArea(pc.cell);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++)
          if (!isSolid(w.tileAt(x, y)) && f.dist[y * MW + x] < 0) stranded.push(`${x},${y}`);
    }
    expect(stranded).toEqual([]);
  });
});
