import { DASH, PICKUP, PLAYER } from '../config';
import type { RunResult } from './score';
import type { Game } from './types';

/**
 * Field kit: permanent upgrades bought between runs with scrap. Every run pays out scrap, win or lose,
 * so even a death moves you forward. Steps are small so the stages keep their balance: a maxed kit is a
 * clear edge, not a different game. Level 0 everywhere is the base game exactly.
 */

export type UpgradeId = 'health' | 'dash' | 'vial' | 'arms' | 'speed';
export type Kit = Record<UpgradeId, number>;

export const KIT_MAX = 5;
/** Scrap to buy level n+1 of any upgrade. */
export const KIT_COST = [60, 120, 200, 300, 450] as const;
export const NO_KIT: Kit = { health: 0, dash: 0, vial: 0, arms: 0, speed: 0 };

/** Per-level steps. */
export const KIT_STEP = { health: 8, dash: 0.08, vial: 0.12, armsAmmo: 15, speed: 0.025 };

export const UPGRADES: { id: UpgradeId; name: string; effect: (lv: number) => string }[] = [
  { id: 'health', name: 'Body armour', effect: (lv) => `${PLAYER.hp + KIT_STEP.health * lv} max health` },
  { id: 'dash', name: 'Running shoes', effect: (lv) => `Dash recharges ${Math.round(KIT_STEP.dash * lv * 100)}% faster` },
  { id: 'vial', name: 'Stronger suppressant', effect: (lv) => `Vials cure ${Math.round(PICKUP.vial * (1 + KIT_STEP.vial * lv))}% infection` },
  { id: 'arms', name: 'Gun oil and spare mags', effect: (lv) => `Start with +${KIT_STEP.armsAmmo * lv} rounds${lv >= 2 ? ` and firepower ${Math.floor(lv / 2)}` : ''}` },
  { id: 'speed', name: 'Light pack', effect: (lv) => `Move ${(KIT_STEP.speed * lv * 100).toFixed(1).replace('.0', '')}% faster` },
];

/** What a kit does to the survivor for one run. */
export interface KitStats { maxHp: number; speed: number; dashCd: number; vial: number; power: number; ammo: number }

export function kitStats(k: Kit = NO_KIT): KitStats {
  return {
    maxHp: PLAYER.hp + KIT_STEP.health * k.health,
    speed: PLAYER.speed * (1 + KIT_STEP.speed * k.speed),
    dashCd: DASH.cooldown * (1 - KIT_STEP.dash * k.dash),
    vial: Math.round(PICKUP.vial * (1 + KIT_STEP.vial * k.vial)),
    power: Math.floor(k.arms / 2),
    ammo: KIT_STEP.armsAmmo * k.arms,
  };
}

/** Next level's price, or null at max. */
export const costOf = (k: Kit, id: UpgradeId) => (k[id] >= KIT_MAX ? null : KIT_COST[k[id]]);

/** Saved kit: scrap in the bank, levels bought, and the date the daily bonus was last used (YYYY-MM-DD). */
export interface KitSave { scrap: number; levels: Kit; daily: string }
export const NEW_SAVE: KitSave = { scrap: 0, levels: { ...NO_KIT }, daily: '' };

/** Buy one level, if affordable. Returns the new save, or null if it can't be bought. */
export function buy(s: KitSave, id: UpgradeId): KitSave | null {
  const c = costOf(s.levels, id);
  if (c === null || s.scrap < c) return null;
  return { ...s, scrap: s.scrap - c, levels: { ...s.levels, [id]: s.levels[id] + 1 } };
}

/** Can anything be bought right now? */
export const canBuyAny = (s: KitSave) => UPGRADES.some((u) => { const c = costOf(s.levels, u.id); return c !== null && s.scrap >= c; });

export const SCRAP = { perKill: 1, perPiece: 15, perStar: 40, clear: 60, dailyMult: 2 };

/** Scrap a run earns before the daily bonus. */
export function scrapFor(g: Pick<Game, 'kills' | 'pieces'>, r: Pick<RunResult, 'win' | 'stars'>) {
  return g.kills * SCRAP.perKill + g.pieces * SCRAP.perPiece + r.stars * SCRAP.perStar + (r.win ? SCRAP.clear : 0);
}

/** Local calendar date, YYYY-MM-DD. */
export const today = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Is today's first-run bonus still waiting? */
export const dailyReady = (s: KitSave, day = today()) => s.daily !== day;

/** Bank a run's scrap; the first run of each day pays double. */
export function bank(s: KitSave, base: number, day = today()): { save: KitSave; gained: number; daily: boolean } {
  const daily = dailyReady(s, day) && base > 0;
  const gained = daily ? base * SCRAP.dailyMult : base;
  return { save: { ...s, scrap: s.scrap + gained, daily: daily ? day : s.daily }, gained, daily };
}

/** Clean up a save read from storage (unknown shape, possibly tampered or from an older version). */
export function cleanSave(v: unknown): KitSave {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<KitSave>;
  const lv = (o.levels && typeof o.levels === 'object' ? o.levels : {}) as Partial<Kit>;
  const int = (n: unknown, max: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0);
  const levels = { ...NO_KIT };
  for (const u of UPGRADES) levels[u.id] = int(lv[u.id], KIT_MAX);
  return { scrap: int(o.scrap, 1e7), levels, daily: typeof o.daily === 'string' ? o.daily : '' };
}

/** Merge the device copy and the account copy: the larger of each. */
export function mergeSaves(a: KitSave, b: KitSave): KitSave {
  const levels = { ...NO_KIT };
  for (const u of UPGRADES) levels[u.id] = Math.max(a.levels[u.id], b.levels[u.id]);
  return { scrap: Math.max(a.scrap, b.scrap), levels, daily: a.daily > b.daily ? a.daily : b.daily };
}
