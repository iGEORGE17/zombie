import { DIFFICULTY, type DifficultyId } from '../config';
import type { AimMode } from '../input/input';
import { STAGES, type StageDef, type StageId } from '../stages';

const KEY = 'antidote-run:difficulty';
const AIM_KEY = 'antidote-run:aim';
const DEFAULT: DifficultyId = 'beginner';

/** Last picked difficulty. Storage can be blocked (private mode), so failures fall back to the default. */
export function loadDifficulty(): DifficultyId {
  try {
    const v = localStorage.getItem(KEY);
    if (v && v in DIFFICULTY) return v as DifficultyId;
  } catch { /* storage unavailable */ }
  return DEFAULT;
}

export function saveDifficulty(id: DifficultyId) {
  try { localStorage.setItem(KEY, id); } catch { /* storage unavailable */ }
}

export function loadAimMode(): AimMode {
  try {
    if (localStorage.getItem(AIM_KEY) === 'manual') return 'manual';
  } catch { /* storage unavailable */ }
  return 'auto';
}

export function saveAimMode(mode: AimMode) {
  try { localStorage.setItem(AIM_KEY, mode); } catch { /* storage unavailable */ }
}

const CLEARED_KEY = 'antidote-run:cleared';
const STAGE_KEY = 'antidote-run:stage';

/** Stages the player has beaten (any difficulty). */
export function loadCleared(): Set<StageId> {
  try {
    const v = JSON.parse(localStorage.getItem(CLEARED_KEY) ?? '[]');
    if (Array.isArray(v)) return new Set(v.filter((id): id is StageId => STAGES.some((s) => s.id === id)));
  } catch { /* storage unavailable or corrupt */ }
  return new Set();
}

export function markCleared(id: StageId) {
  const cleared = loadCleared();
  cleared.add(id);
  try { localStorage.setItem(CLEARED_KEY, JSON.stringify([...cleared])); } catch { /* storage unavailable */ }
}

/** A stage is open if it is the first one or the stage before it has been cleared. */
export function isUnlocked(stage: StageDef, cleared: Set<StageId>) {
  const i = STAGES.indexOf(stage);
  return i <= 0 || cleared.has(STAGES[i - 1].id);
}

/** Last stage picked on the menu, if it is still unlocked. */
export function loadStage(): StageDef {
  try {
    const id = localStorage.getItem(STAGE_KEY) as StageId | null;
    const s = id && STAGES.find((st) => st.id === id);
    if (s && isUnlocked(s, loadCleared())) return s;
  } catch { /* storage unavailable */ }
  return STAGES[0];
}

export function saveStage(id: StageId) {
  try { localStorage.setItem(STAGE_KEY, id); } catch { /* storage unavailable */ }
}
