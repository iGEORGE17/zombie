import { describe, expect, it } from 'vitest';
import { DIFFICULTY, KIND } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { damageEnemy } from '../src/game/combat';
import { mkEnemy } from '../src/game/enemies';
import { KILL_POINTS, STREAK, parTime, runResult, scoreKill, streakMult, updateStreak } from '../src/game/score';
import { newGame } from '../src/game/state';
import type { GameEvent } from '../src/game/types';
import { update } from '../src/game/update';
import { Input } from '../src/input/input';
import { mergeRecord, mergeRecords } from '../src/save/prefs';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

const level = makeLevel(STAGES[0], true);
const setup = (diff = DIFFICULTY.standard) =>
  newGame(level, { radio() {}, objective() {}, end() {} }, { diff, rng: mulberry32(5), fxRng: mulberry32(6) });

describe('score', () => {
  it('kills chain into a streak that raises the multiplier, capped', () => {
    const g = setup();
    expect(scoreKill(g, 'walker')).toBe(KILL_POINTS.walker);
    expect(scoreKill(g, 'walker')).toBe(Math.round(KILL_POINTS.walker * 1.1));
    expect(g.streak).toBe(2);
    expect(streakMult(100)).toBe(STREAK.maxMult);
  });

  it('the streak breaks after the window', () => {
    const g = setup();
    scoreKill(g, 'runner'); scoreKill(g, 'runner');
    updateStreak(g, STREAK.window + 0.01);
    expect(g.streak).toBe(0);
    expect(scoreKill(g, 'runner')).toBe(KILL_POINTS.runner);
    expect(g.bestStreak).toBe(2);
  });

  it('a loss scores kills only and earns no stars', () => {
    const g = setup();
    g.score = 420; g.kills = 30; g.t = 100;
    const r = runResult(g, 'hp');
    expect(r).toMatchObject({ win: false, total: 420, stars: 0, clearBonus: 0, timeBonus: 0 });
  });

  it('a fast, clean win earns all three stars and every bonus', () => {
    const g = setup();
    g.score = 1000; g.t = parTime(g) - 60; g.p.hp = 80; g.p.inf = 20;
    const r = runResult(g, 'win');
    expect(r.stars).toBe(3);
    expect(r.timeBonus).toBe(600);
    expect(r.healthBonus).toBe(800);
    expect(r.total).toBe(1000 + 2000 + 600 + 800);
  });

  it('a slow, sick win earns one star', () => {
    const g = setup();
    g.t = parTime(g) + 10; g.p.inf = 80;
    expect(runResult(g, 'win').starsEarned).toEqual([true, false, false]);
  });

  it('beginner gets a longer par', () => {
    expect(parTime(setup(DIFFICULTY.beginner))).toBeGreaterThan(parTime(setup()));
  });
});

describe('events', () => {
  it('a shot and a kill are reported to the presentation layer', () => {
    const g = setup();
    g.enemies = []; g.items = []; g.spawnT = Infinity;
    const z = mkEnemy(g.rng, g.diff, 'walker', g.p.x + 120, g.p.y);
    g.enemies.push(z);
    const input = new Input();
    input.keys.Space = true;
    update(g, input, 0.016);
    expect(g.events.some((e) => e.type === 'shot')).toBe(true);
    damageEnemy(g, z, KIND.walker.hp, 0);
    const kill = g.events.find((e): e is Extract<GameEvent, { type: 'kill' }> => e.type === 'kill');
    expect(kill).toMatchObject({ kind: 'walker', points: KILL_POINTS.walker });
    expect(g.corpses).toHaveLength(1);
    expect(g.score).toBe(KILL_POINTS.walker);
  });

  it('effects use their own RNG, so they never change the run', () => {
    const a = setup(), b = setup();
    b.fxRng = mulberry32(999);
    const input = new Input();
    input.keys.Space = true;
    for (let i = 0; i < 400; i++) { update(a, input, 0.05); update(b, input, 0.05); }
    expect(b.kills).toBe(a.kills);
    expect(b.enemies.map((e) => e.x)).toEqual(a.enemies.map((e) => e.x));
  });
});

describe('records', () => {
  it('keep the best score, fastest clear and most stars', () => {
    let r = mergeRecord(null, { score: 500, time: null, stars: 0 });
    expect(r).toEqual({ score: 500, time: null, stars: 0 });
    r = mergeRecord(r, { score: 300, time: 250, stars: 2 });
    expect(r).toEqual({ score: 500, time: 250, stars: 2 });
    r = mergeRecord(r, { score: 900, time: 300, stars: 1 });
    expect(r).toEqual({ score: 900, time: 250, stars: 2 });
  });

  it('merging two devices never loses progress', () => {
    const a = { 'dead-city:beginner': { score: 100, time: 400, stars: 1 } };
    const b = { 'dead-city:beginner': { score: 50, time: 300, stars: 2 }, 'radio-tower:standard': { score: 9, time: null, stars: 0 } };
    expect(mergeRecords(a, b)).toEqual({
      'dead-city:beginner': { score: 100, time: 300, stars: 2 },
      'radio-tower:standard': { score: 9, time: null, stars: 0 },
    });
  });
});
