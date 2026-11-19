import { describe, expect, it } from 'vitest';
import { DIFFICULTY, HAZARD, KIND, MATRIARCH, MOLOTOV, PATIENT0, T } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { makeAutopilot } from '../src/dev/autopilot';
import { damageEnemy, lobMolotov } from '../src/game/combat';
import { mkEnemy } from '../src/game/enemies';
import { addHazard } from '../src/game/hazards';
import { newGame } from '../src/game/state';
import type { EndReason } from '../src/game/types';
import { update } from '../src/game/update';
import { Input } from '../src/input/input';
import { STAGES, compoundCentre } from '../src/stages';
import { makeLevel } from '../src/world/level';

const [DEAD_CITY, RADIO_TOWER, WARD, DOCKS, LAB] = STAGES;
const levels = new Map(STAGES.map((s) => [s, makeLevel(s, true)]));

function setup(stage = WARD, seed = 4) {
  const radio: string[] = [], ends: EndReason[] = [];
  const g = newGame(levels.get(stage)!, { radio: (who, text) => radio.push(`${who}: ${text}`), objective() {}, end: (r) => ends.push(r) },
    { diff: DIFFICULTY.standard, rng: mulberry32(seed), fxRng: mulberry32(seed + 1) });
  return { g, radio, ends };
}

/** Empty arena around the player: no horde, no items. */
function quiet(stage = WARD) {
  const s = setup(stage);
  s.g.enemies = []; s.g.items = []; s.g.spawnT = Infinity;
  return s;
}

describe('new stage bosses', () => {
  it.each([[WARD, 'patient0'], [DOCKS, 'vex'], [LAB, 'matriarch']] as const)('%s puts its boss at the compound', (stage, kind) => {
    const { g } = setup(stage);
    const c = compoundCentre(stage);
    expect(g.boss.kind).toBe(kind);
    expect([g.boss.x, g.boss.y]).toEqual([c.x, c.y]);
  });
});

describe('hazards', () => {
  it('acid raises infection inside the cloud and not outside', () => {
    const { g } = quiet();
    addHazard(g, 'acid', g.p.x, g.p.y);
    update(g, new Input(), HAZARD.tick);
    const inside = g.p.inf;
    expect(inside).toBeGreaterThan(0.5);
    g.p.x += 5 * T;
    const before = g.p.inf;
    update(g, new Input(), HAZARD.tick);
    expect(g.p.inf - before).toBeLessThan(0.2); // only the base infection rate
  });

  it('fire burns the player and zombies, then burns out', () => {
    const { g } = quiet();
    const z = mkEnemy(g.rng, g.diff, 'walker', g.p.x + 3 * T, g.p.y);
    g.enemies.push(z);
    addHazard(g, 'fire', g.p.x, g.p.y);
    addHazard(g, 'fire', z.x, z.y);
    for (let t = 0; t < 1; t += 0.05) update(g, new Input(), 0.05);
    expect(g.p.hp).toBeLessThan(100);
    expect(z.hp).toBeLessThan(KIND.walker.hp);
    for (let t = 0; t < HAZARD.fire.life + 0.5; t += 0.1) update(g, new Input(), 0.1);
    expect(g.hazards).toHaveLength(0);
  });

  it('a bloater leaves an acid cloud when it dies', () => {
    const { g } = quiet();
    const b = mkEnemy(g.rng, g.diff, 'bloater', g.p.x + 6 * T, g.p.y);
    g.enemies.push(b);
    damageEnemy(g, b, KIND.bloater.hp, 0);
    expect(g.hazards.map((h) => h.kind)).toEqual(['acid']);
    expect(g.events.some((e) => e.type === 'burst')).toBe(true);
  });

  it('a bloater that reaches you bursts on contact', () => {
    const { g } = quiet();
    g.enemies.push(mkEnemy(g.rng, g.diff, 'bloater', g.p.x + 10, g.p.y));
    update(g, new Input(), 0.02);
    expect(g.enemies).toHaveLength(0);
    expect(g.hazards[0]?.kind).toBe('acid');
    expect(g.p.hp).toBeLessThan(100);
  });

  it('a molotov arcs to its target and bursts into fire', () => {
    const { g } = quiet(DOCKS);
    const thrower = mkEnemy(g.rng, g.diff, 'torch', g.p.x + 6 * T, g.p.y);
    lobMolotov(g, thrower, g.p.x, g.p.y);
    for (let t = 0; t < MOLOTOV.flight + 0.1; t += 0.05) update(g, new Input(), 0.05);
    expect(g.hazards.map((h) => h.kind)).toEqual(['fire']);
    expect(Math.hypot(g.hazards[0].x - g.p.x, g.hazards[0].y - g.p.y)).toBeLessThan(1);
  });
});

describe('enemy mix', () => {
  it('Harbor Docks Ash Crew includes Torches; earlier stages have none', () => {
    expect(setup(DOCKS).g.enemies.some((e) => e.kind === 'torch')).toBe(true);
    for (const s of [DEAD_CITY, RADIO_TOWER, WARD]) expect(setup(s).g.enemies.some((e) => e.kind === 'torch')).toBe(false);
  });

  it('bloaters join the horde on Quarantine Ward', () => {
    // A per-spawn roll, so look across a few runs rather than trusting one seed's luck
    let bloaters = 0;
    for (const seed of [11, 12, 13]) {
      const { g } = setup(WARD, seed);
      g.p.hp = Infinity; g.p.inf = -1e9; g.items = [];
      for (let i = 0; i < 150 / 0.1; i++) {
        update(g, new Input(), 0.1);
        bloaters = Math.max(bloaters, g.enemies.filter((e) => e.kind === 'bloater' && e !== g.boss).length);
      }
    }
    expect(bloaters).toBeGreaterThan(0);
  }, 30000);
});

describe('boss phases', () => {
  function arena(stage: typeof WARD) {
    const s = quiet(stage);
    const { g } = s;
    g.enemies = [g.boss];
    g.boss.alert = true;
    g.p.x = g.boss.x - 3 * T; g.p.y = g.boss.y; // west: the Docks compound backs onto the map edge
    g.p.hp = 1e6;
    g.flow.compute(g.world.grid, g.p.x, g.p.y);
    return s;
  }

  it('Patient Zero splits off a pack at each health threshold', () => {
    const { g } = arena(WARD);
    const b = g.boss;
    damageEnemy(g, b, b.max * (1 - PATIENT0.splitAt[0]) + 1, 0);
    update(g, new Input(), 0.02);
    expect(b.phase).toBe(1);
    const afterFirst = g.enemies.length;
    expect(afterFirst).toBeGreaterThan(1);
    expect(g.enemies.some((e) => e.kind === 'bloater')).toBe(true);
    damageEnemy(g, b, b.max * (PATIENT0.splitAt[0] - PATIENT0.splitAt[1]), 0);
    update(g, new Input(), 0.02);
    expect(b.phase).toBe(2);
  });

  it('Patient Zero winds up, then sprays an acid nova', () => {
    const { g } = arena(WARD);
    g.boss.novaCd = 0;
    update(g, new Input(), 0.02);
    expect(g.boss.windup).toBeGreaterThan(0);
    for (let t = 0; t < PATIENT0.windup + 0.1; t += 0.02) update(g, new Input(), 0.02);
    expect(g.bullets.filter((b) => b.acid).length).toBeGreaterThanOrEqual(PATIENT0.novaShots - 1);
  });

  it('the Matriarch enrages below half health', () => {
    const { g, radio } = arena(LAB);
    const b = g.boss, sp = b.sp;
    damageEnemy(g, b, b.max * (1 - MATRIARCH.phase2) + 1, 0);
    update(g, new Input(), 0.02);
    expect(b.phase).toBe(1);
    expect(b.sp).toBeCloseTo(sp * MATRIARCH.enrage);
    expect(g.events.length + radio.length).toBeGreaterThan(0);
    expect(radio.some((r) => /Okoro/.test(r))).toBe(true);
  });

  it('Vex fires shotgun spreads and lobs molotovs', () => {
    const { g } = arena(DOCKS);
    g.boss.cd = 0; g.boss.novaCd = 0;
    update(g, new Input(), 0.02);
    expect(g.bullets.filter((b) => !b.lob).length).toBeGreaterThanOrEqual(3);
    expect(g.bullets.filter((b) => b.lob).length).toBeGreaterThanOrEqual(3);
  });
});

describe('every stage can be finished', () => {
  it.each(STAGES.map((s) => [s.name, s] as const))('%s: pieces, boss, goal', (_, stage) => {
    const { g, ends } = setup(stage, 2);
    const pilot = makeAutopilot(), input = new Input();
    for (let i = 0; i < 600 / 0.05 && !g.over; i++) {
      pilot(g, input, 0.05);
      g.p.hp = 100; g.p.inf = 0; // keep the bot alive: this checks the objective chain, not balance
      update(g, input, 0.05);
      g.events.length = 0;
    }
    expect(g.pieces).toBe(3);
    expect(g.boss.dead).toBe(true);
    expect(ends).toEqual(['win']);
  }, 30000);
});
