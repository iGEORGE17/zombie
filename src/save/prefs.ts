/**
 * Preferences and progress.
 *
 * Everything is written to localStorage and, once the CrazyGames SDK is up, to its data module
 * (synced to the player's account when they are logged in). Reads prefer localStorage and fall back to
 * the data module, so progress follows a logged-in player to a new device. `syncProgress()` merges the
 * two copies when the SDK becomes available. Storage can be blocked (private mode): every access is guarded.
 */
import { DIFFICULTY, type DifficultyId } from '../config';
import { type KitSave, cleanSave, mergeSaves } from '../game/kit';
import type { AimMode } from '../input/input';
import { platform } from '../platform/crazygames';
import { STAGES, type StageDef, type StageId } from '../stages';

const local = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};
const store = {
  get: (k: string) => local.get(k) ?? platform.dataGet(k),
  set(k: string, v: string) { local.set(k, v); platform.dataSet(k, v); },
};
const readJSON = <T>(raw: string | null, fallback: T): T => {
  try { return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
};

const KEY = 'antidote-run:difficulty';
const AIM_KEY = 'antidote-run:aim';
const VIEW_KEY = 'antidote-run:view';
const CLEARED_KEY = 'antidote-run:cleared';
const STAGE_KEY = 'antidote-run:stage';
const RECORDS_KEY = 'antidote-run:records';
const AUDIO_KEY = 'antidote-run:audio';
const KIT_KEY = 'antidote-run:kit';
const DEFAULT: DifficultyId = 'beginner';

/** Last picked difficulty. */
export function loadDifficulty(): DifficultyId {
  const v = store.get(KEY);
  return v && v in DIFFICULTY ? (v as DifficultyId) : DEFAULT;
}
export const saveDifficulty = (id: DifficultyId) => store.set(KEY, id);

export const loadAimMode = (): AimMode => (store.get(AIM_KEY) === 'manual' ? 'manual' : 'auto');
export const saveAimMode = (mode: AimMode) => store.set(AIM_KEY, mode);

/** Camera: behind the survivor's shoulder (default) or the overhead view. */
export type ViewMode = 'behind' | 'overhead';
export const loadView = (): ViewMode => (store.get(VIEW_KEY) === 'overhead' ? 'overhead' : 'behind');
export const saveView = (v: ViewMode) => store.set(VIEW_KEY, v);

export interface AudioPrefs { sfx: boolean; music: boolean }
export function loadAudio(): AudioPrefs {
  const v = readJSON<Partial<AudioPrefs>>(store.get(AUDIO_KEY), {});
  return { sfx: v.sfx !== false, music: v.music !== false };
}
export const saveAudio = (a: AudioPrefs) => store.set(AUDIO_KEY, JSON.stringify(a));

/** Stages the player has beaten (any difficulty). */
export function loadCleared(): Set<StageId> {
  const v = readJSON<unknown>(store.get(CLEARED_KEY), []);
  return new Set(Array.isArray(v) ? v.filter((id): id is StageId => STAGES.some((s) => s.id === id)) : []);
}

export function markCleared(id: StageId) {
  const cleared = loadCleared();
  cleared.add(id);
  store.set(CLEARED_KEY, JSON.stringify([...cleared]));
}

/** A stage is open if it is the first one or the stage before it has been cleared. */
export function isUnlocked(stage: StageDef, cleared: Set<StageId>) {
  const i = STAGES.indexOf(stage);
  return i <= 0 || cleared.has(STAGES[i - 1].id);
}

/** Last stage picked on the menu, if it is still unlocked. */
export function loadStage(): StageDef {
  const id = store.get(STAGE_KEY) as StageId | null;
  const s = id && STAGES.find((st) => st.id === id);
  return s && isUnlocked(s, loadCleared()) ? s : STAGES[0];
}
export const saveStage = (id: StageId) => store.set(STAGE_KEY, id);

/** Best results for one stage on one difficulty. `time` is the fastest clear (null until cleared). */
export interface StageRecord { score: number; time: number | null; stars: number }
export type Records = Record<string, StageRecord>;
export const recordKey = (stage: StageId, diff: DifficultyId) => `${stage}:${diff}`;

const cleanRecords = (v: unknown): Records => {
  const out: Records = {};
  if (!v || typeof v !== 'object') return out;
  for (const [k, r] of Object.entries(v as Record<string, Partial<StageRecord>>)) {
    if (!r || typeof r !== 'object') continue;
    out[k] = {
      score: Number.isFinite(r.score) ? Number(r.score) : 0,
      time: typeof r.time === 'number' && Number.isFinite(r.time) ? r.time : null,
      stars: Math.max(0, Math.min(3, Number(r.stars) || 0)),
    };
  }
  return out;
};

export const loadRecords = (): Records => cleanRecords(readJSON<unknown>(store.get(RECORDS_KEY), {}));

export function getRecord(stage: StageId, diff: DifficultyId): StageRecord | null {
  return loadRecords()[recordKey(stage, diff)] ?? null;
}

/** Fold one run into the best record. */
export function mergeRecord(prev: StageRecord | null, run: { score: number; time: number | null; stars: number }): StageRecord {
  const time = run.time === null ? prev?.time ?? null : prev?.time == null ? run.time : Math.min(prev.time, run.time);
  return { score: Math.max(prev?.score ?? 0, run.score), time, stars: Math.max(prev?.stars ?? 0, run.stars) };
}

/** Save a finished run. Returns the previous record (null if this is the first). */
export function saveRun(stage: StageId, diff: DifficultyId, run: { score: number; time: number | null; stars: number }) {
  const all = loadRecords(), k = recordKey(stage, diff), prev = all[k] ?? null;
  all[k] = mergeRecord(prev, run);
  store.set(RECORDS_KEY, JSON.stringify(all));
  return prev;
}

/** Union of two record sets, keeping the best of each field. */
export function mergeRecords(a: Records, b: Records): Records {
  const out: Records = { ...a };
  for (const [k, r] of Object.entries(b)) out[k] = mergeRecord(out[k] ?? null, r);
  return out;
}

/**
 * Merge localStorage and the data module (call once the SDK is ready). Progress only ever grows:
 * cleared stages are unioned and records keep their best values. Returns true if local data changed.
 */
/** Field kit: scrap, upgrades bought, and the last daily-bonus date. */
export const loadKit = (): KitSave => cleanSave(readJSON<unknown>(store.get(KIT_KEY), {}));
export const saveKit = (k: KitSave) => store.set(KIT_KEY, JSON.stringify(k));

export function syncProgress(): boolean {
  const lc = local.get(CLEARED_KEY), cc = platform.dataGet(CLEARED_KEY);
  const lr = local.get(RECORDS_KEY), cr = platform.dataGet(RECORDS_KEY);
  const cleared = new Set([...readJSON<string[]>(lc, []), ...readJSON<string[]>(cc, [])].filter((id) => STAGES.some((s) => s.id === id)));
  const records = mergeRecords(cleanRecords(readJSON<unknown>(lr, {})), cleanRecords(readJSON<unknown>(cr, {})));
  const c = JSON.stringify([...cleared]), r = JSON.stringify(records);
  store.set(CLEARED_KEY, c);
  store.set(RECORDS_KEY, r);
  const lk = local.get(KIT_KEY);
  const kit = JSON.stringify(mergeSaves(cleanSave(readJSON<unknown>(lk, {})), cleanSave(readJSON<unknown>(platform.dataGet(KIT_KEY), {}))));
  store.set(KIT_KEY, kit);
  // Preferences live on too: copy any the data module has that this device doesn't.
  for (const k of [KEY, AIM_KEY, VIEW_KEY, STAGE_KEY, AUDIO_KEY]) {
    const v = local.get(k) ?? platform.dataGet(k);
    if (v !== null) store.set(k, v);
  }
  return c !== (lc ?? '[]') || r !== (lr ?? '{}') || kit !== (lk ?? JSON.stringify(cleanSave({})));
}
