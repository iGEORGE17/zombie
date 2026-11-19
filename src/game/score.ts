import { type EnemyKind, PLAYER } from '../config';
import type { EndReason, Game } from './types';

/** Points per kill, before the streak multiplier. */
export const KILL_POINTS: Record<EnemyKind, number> = {
  walker: 10, runner: 15, spitter: 20, bloater: 30, brute: 40, scav: 50, torch: 60,
  kane: 1000, abomination: 1500, patient0: 1200, vex: 1300, matriarch: 2500,
};

/** Kills less than `window` seconds apart chain a streak; each step adds `step` to the multiplier, up to `maxMult`. */
export const STREAK = { window: 1.6, step: 0.1, maxMult: 2, popupAt: [3, 5, 8, 12, 16, 20, 25, 30] };

export const BONUS = { clear: 2000, perSecondUnderPar: 10, perHp: 10 };

/** Record a kill: extends the streak and returns the points scored. */
export function scoreKill(g: Game, kind: EnemyKind): number {
  g.streak = g.streakT > 0 ? g.streak + 1 : 1;
  g.streakT = STREAK.window;
  g.bestStreak = Math.max(g.bestStreak, g.streak);
  const pts = Math.round(KILL_POINTS[kind] * streakMult(g.streak));
  g.score += pts;
  return pts;
}

export const streakMult = (streak: number) => Math.min(STREAK.maxMult, 1 + Math.max(0, streak - 1) * STREAK.step);

export function updateStreak(g: Game, dt: number) {
  if (g.streakT <= 0) return;
  g.streakT -= dt;
  if (g.streakT <= 0) g.streak = 0;
}

/** Par time in seconds for this stage on this difficulty. */
export const parTime = (g: Pick<Game, 'stage' | 'diff'>) => Math.round(g.stage.par * g.diff.parScale);

/** Infection must be below this at the finish for the third star. */
export const CLEAN_INFECTION = 50;

export interface RunResult {
  win: boolean;
  kills: number;
  killScore: number;
  clearBonus: number;
  timeBonus: number;
  healthBonus: number;
  total: number;
  time: number;
  par: number;
  /** 0–3. One for clearing, one for beating par, one for finishing with infection under CLEAN_INFECTION. */
  stars: number;
  starsEarned: [boolean, boolean, boolean];
  bestStreak: number;
}

export function runResult(g: Game, reason: EndReason): RunResult {
  const win = reason === 'win', par = parTime(g);
  const underPar = win && g.t <= par;
  const clean = win && g.p.inf < CLEAN_INFECTION;
  const clearBonus = win ? BONUS.clear : 0;
  const timeBonus = win ? Math.max(0, Math.round((par - g.t) * BONUS.perSecondUnderPar)) : 0;
  const healthBonus = win ? Math.round(Math.max(0, Math.min(PLAYER.hp, g.p.hp)) * BONUS.perHp) : 0;
  const starsEarned: [boolean, boolean, boolean] = [win, underPar, clean];
  return {
    win, kills: g.kills, killScore: g.score, clearBonus, timeBonus, healthBonus,
    total: g.score + clearBonus + timeBonus + healthBonus,
    time: g.t, par, stars: starsEarned.filter(Boolean).length, starsEarned, bestStreak: g.bestStreak,
  };
}
