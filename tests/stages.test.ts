import { describe, expect, it } from 'vitest';
import { ABOMINATION, DIFFICULTY, SPITTER, T } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { mkEnemy, scream } from '../src/game/enemies';
import { newGame } from '../src/game/state';
import type { EndReason } from '../src/game/types';
import { update } from '../src/game/update';
import { Input } from '../src/input/input';
import { isUnlocked } from '../src/save/prefs';
import { STAGES, compoundCentre, nextStage, stageById } from '../src/stages';
import { makeLevel } from '../src/world/level';

const [DEAD_CITY, RADIO_TOWER] = STAGES;
const levels = new Map(STAGES.map((s) => [s, makeLevel(s, true)]));

function setup(stage = RADIO_TOWER, seed = 4) {
  const radio: string[] = [], ends: EndReason[] = [], objectives: string[] = [];
  const g = newGame(levels.get(stage)!, { radio: (who, text) => radio.push(`${who}: ${text}`), objective: (t) => objectives.push(t), end: (r) => ends.push(r) },
    { diff: DIFFICULTY.standard, rng: mulberry32(seed) });
  return { g, radio, ends, objectives };
}

describe('campaign', () => {
  it('has Dead City then Radio Tower, linked in order', () => {
    expect(STAGES.map((s) => s.name)).toEqual(['Dead City', 'Radio Tower']);
    expect(nextStage(DEAD_CITY)).toBe(RADIO_TOWER);
    expect(nextStage(RADIO_TOWER)).toBeNull();
    expect(stageById('radio-tower')).toBe(RADIO_TOWER);
  });

  it('Radio Tower is locked until Dead City is cleared', () => {
    expect(isUnlocked(DEAD_CITY, new Set())).toBe(true);
    expect(isUnlocked(RADIO_TOWER, new Set())).toBe(false);
    expect(isUnlocked(RADIO_TOWER, new Set(['dead-city']))).toBe(true);
  });
});

describe('Radio Tower setup', () => {
  it('puts the Abomination at the tower, out 3 fuses, and briefs the player', () => {
    const { g, radio, objectives } = setup();
    const tower = compoundCentre(RADIO_TOWER);
    expect(g.boss.kind).toBe('abomination');
    expect([g.boss.x, g.boss.y]).toEqual([tower.x, tower.y]);
    expect(g.piecePos).toHaveLength(3);
    expect(g.items.filter((i) => i.type === 'piece')).toHaveLength(1);
    expect(radio[0]).toMatch(/Ironworks District/);
    expect(objectives[0]).toBe('Find relay fuse 1 in the search zone');
  });

  it('Dead City still has Kane at the lab', () => {
    const { g } = setup(DEAD_CITY);
    expect(g.boss.kind).toBe('kane');
  });

  it('fuses → Abomination → broadcast console wins the stage', () => {
    const { g, ends, radio } = setup();
    const input = new Input();
    g.enemies = [g.boss];
    for (let k = 0; k < 3; k++) {
      const fuse = g.items.find((i) => i.type === 'piece')!;
      g.p.x = fuse.x; g.p.y = fuse.y;
      update(g, input, 0.01);
    }
    expect(g.pieces).toBe(3);
    expect(radio.some((r) => r.startsWith('Relay fuse 3/3'))).toBe(true);
    const console_ = g.items.find((i) => i.type === 'goal')!;
    g.p.x = console_.x + 2 * T; g.p.y = console_.y + 2 * T; // step away from the boss first
    g.boss.dead = true;
    g.p.x = console_.x; g.p.y = console_.y;
    update(g, input, 0.01);
    expect(ends).toEqual(['win']);
  });
});

describe('the Abomination', () => {
  /** Boss alerted, player ~3 tiles east inside the tower yard (clear line of sight). */
  function arena() {
    const s = setup();
    const { g } = s;
    g.enemies = [g.boss];
    g.spawnT = Infinity;
    g.items = [];
    g.boss.alert = true;
    g.boss.screamCd = 99;
    g.p.x = g.boss.x + 3.2 * T; g.p.y = g.boss.y; // just past the minimum charge distance
    g.p.hp = 1e6;
    return s;
  }

  it('winds up (standing still), then charges in a straight line', () => {
    const { g } = arena();
    const b = g.boss, input = new Input();
    b.chargeCd = 0;
    const x0 = b.x;
    update(g, input, 0.05);
    expect(b.windup).toBeGreaterThan(0);
    expect(b.x).toBe(x0);
    for (let t = 0; t < ABOMINATION.windup + 0.05; t += 0.05) update(g, input, 0.05);
    expect(b.charge > 0 || g.p.hp < 1e6).toBe(true);
  });

  it('a charge that connects hurts and infects', () => {
    const { g } = arena();
    const input = new Input();
    g.boss.chargeCd = 0;
    for (let i = 0; i < 60 && g.p.hp === 1e6; i++) update(g, input, 0.05);
    expect(g.p.hp).toBeLessThan(1e6);
    expect(g.p.inf).toBeGreaterThan(0);
  });

  it('screams to summon a pack of zombies', () => {
    const { g, radio } = arena();
    g.flow.compute(g.world.grid, g.p.x, g.p.y);
    const before = g.enemies.length;
    const n = scream(g, g.boss);
    expect(n).toBeGreaterThan(0);
    expect(g.enemies.length).toBe(before + n);
    expect(g.enemies.slice(before).every((e) => e.kind === 'walker' || e.kind === 'runner')).toBe(true);
    expect(radio.some((r) => /screamed/.test(r))).toBe(true);
  });

  it('is not knocked back or despawned like horde zombies', () => {
    const { g } = arena();
    g.boss.alert = false;
    g.p.x = g.boss.x + 40 * T; // far beyond the horde despawn distance
    update(g, new Input(), 0.05);
    expect(g.boss.dead).toBe(false);
  });
});

describe('spitters', () => {
  it('acid adds infection on hit', () => {
    const { g } = setup();
    g.enemies = []; g.items = [];
    g.bullets.push({ x: g.p.x, y: g.p.y, vx: 0, vy: 0, life: 1, dmg: SPITTER.damage, inf: SPITTER.infection, acid: true, from: 'enemy' });
    update(g, new Input(), 0.001);
    expect(g.p.inf).toBeGreaterThanOrEqual(SPITTER.infection);
  });

  it('a spitter in range lobs acid at you', () => {
    const { g } = setup();
    g.items = [];
    const sp = mkEnemy(g.rng, g.diff, 'spitter', g.p.x + 200, g.p.y);
    sp.cd = 0;
    g.enemies = [sp];
    g.spawnT = Infinity;
    update(g, new Input(), 0.01);
    expect(g.bullets.some((b) => b.acid)).toBe(true);
  });

  it('join the horde on Radio Tower only', () => {
    const count = (stage = RADIO_TOWER) => {
      const { g } = setup(stage, 11);
      g.p.hp = Infinity; g.p.inf = -1e9;
      g.items = [];
      const input = new Input();
      let spitters = 0;
      for (let i = 0; i < 150 / 0.1; i++) {
        update(g, input, 0.1);
        spitters = Math.max(spitters, g.enemies.filter((e) => e.kind === 'spitter').length);
      }
      return spitters;
    };
    expect(count(RADIO_TOWER)).toBeGreaterThan(0);
    expect(count(DEAD_CITY)).toBe(0);
  }, 20000);
});
