import { describe, expect, it } from 'vitest';
import { DASH, DIFFICULTY, PICKUP, PLAYER } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import {
  KIT_COST, KIT_MAX, type KitSave, NEW_SAVE, NO_KIT, SCRAP, bank, buy, canBuyAny, cleanSave, kitStats, mergeSaves, scrapFor,
} from '../src/game/kit';
import { updatePlayer } from '../src/game/player';
import { newGame } from '../src/game/state';
import { Input } from '../src/input/input';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

const level = makeLevel(STAGES[0], true);
const game = (kit?: typeof NO_KIT) =>
  newGame(level, { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY.standard, rng: mulberry32(9), fxRng: mulberry32(10), kit });

describe('scrap', () => {
  it('pays for kills, pages, stars and a clear, win or lose', () => {
    expect(scrapFor({ kills: 90, pieces: 1 }, { win: false, stars: 0 })).toBe(90 + SCRAP.perPiece);
    expect(scrapFor({ kills: 120, pieces: 3 }, { win: true, stars: 2 })).toBe(120 + 3 * SCRAP.perPiece + 2 * SCRAP.perStar + SCRAP.clear);
  });

  it("a new player's first short run (with the daily double) already buys an upgrade", () => {
    const first = bank(NEW_SAVE, scrapFor({ kills: 40, pieces: 1 }, { win: false, stars: 0 }));
    expect(canBuyAny(first.save)).toBe(true);
  });

  it('the first run of each day pays double, once', () => {
    const a = bank(NEW_SAVE, 100, '2026-12-02');
    expect([a.gained, a.daily, a.save.scrap]).toEqual([200, true, 200]);
    const b = bank(a.save, 100, '2026-12-02');
    expect([b.gained, b.daily, b.save.scrap]).toEqual([100, false, 300]);
    const c = bank(b.save, 100, '2026-12-03');
    expect([c.gained, c.daily]).toEqual([200, true]);
    // A run that earns nothing doesn't use up the day's bonus.
    expect(bank(c.save, 0, '2026-12-04').save.daily).toBe('2026-12-03');
  });
});

describe('upgrades', () => {
  it('buying costs scrap, raises the level, and stops at the max', () => {
    let s: KitSave = { ...NEW_SAVE, scrap: 10_000 };
    for (let i = 0; i < KIT_MAX; i++) s = buy(s, 'health')!;
    expect(s.levels.health).toBe(KIT_MAX);
    expect(s.scrap).toBe(10_000 - KIT_COST.reduce((a, b) => a + b, 0));
    expect(buy(s, 'health')).toBeNull();
    expect(buy({ ...NEW_SAVE, scrap: KIT_COST[0] - 1 }, 'dash')).toBeNull();
    expect(canBuyAny({ ...NEW_SAVE, scrap: KIT_COST[0] })).toBe(true);
  });

  it('level 0 is exactly the base game', () => {
    expect(kitStats(NO_KIT)).toEqual({ maxHp: PLAYER.hp, speed: PLAYER.speed, dashCd: DASH.cooldown, vial: PICKUP.vial, power: 0, ammo: 0 });
    const a = game(), b = game(NO_KIT);
    expect({ ...a.p, target: null }).toEqual({ ...b.p, target: null });
    expect(a.enemies.map((e) => [e.kind, e.x, e.y])).toEqual(b.enemies.map((e) => [e.kind, e.x, e.y]));
  });

  it('each upgrade changes its stat in a run', () => {
    const max = { health: 5, dash: 5, vial: 5, arms: 5, speed: 5 };
    const g = game(max), base = game();
    expect(g.p.hp).toBe(PLAYER.hp + 40);
    expect(g.p.stats.dashCd).toBeLessThan(DASH.cooldown * 0.65);
    expect(g.p.stats.vial).toBeGreaterThan(PICKUP.vial * 1.5);
    expect(g.p.ammo).toBe(base.p.ammo + 75);
    expect(g.p.power).toBe(2);
    // Faster on foot: one second of walking east covers more ground.
    const walk = (gg: typeof g) => { const i = new Input(); i.keys.KeyD = true; const x0 = gg.p.x; for (let k = 0; k < 10; k++) updatePlayer(gg, i, 0.1); return gg.p.x - x0; };
    expect(walk(g)).toBeGreaterThan(walk(base) * 1.1);
  });
});

describe('kit save', () => {
  it('cleans what storage hands back', () => {
    expect(cleanSave(null)).toEqual(NEW_SAVE);
    expect(cleanSave({ scrap: -5, levels: { health: 99, dash: 'x' }, daily: 3 })).toEqual({ scrap: 0, levels: { ...NO_KIT, health: KIT_MAX }, daily: '' });
  });

  it('merges device and account copies, keeping the larger of each', () => {
    const a: KitSave = { scrap: 50, levels: { ...NO_KIT, health: 2 }, daily: '2026-12-01' };
    const b: KitSave = { scrap: 300, levels: { ...NO_KIT, dash: 1 }, daily: '2026-12-02' };
    expect(mergeSaves(a, b)).toEqual({ scrap: 300, levels: { ...NO_KIT, health: 2, dash: 1 }, daily: '2026-12-02' });
  });
});
