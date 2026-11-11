import { describe, expect, it } from 'vitest';
import { FlowField } from '../src/ai/flowfield';
import { MH, MW } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { STAGES, compoundCentre, pieceArea, startPos } from '../src/stages';
import type { StageDef } from '../src/stages';
import { buildCity } from '../src/world/city';
import { World, isRoad, isSolid } from '../src/world/world';

const city = (s: StageDef, seed = s.seed) => buildCity(mulberry32(seed), { goal: s.goal, ...s.city });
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
