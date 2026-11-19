import { CELL, T } from '../config';
import { DEAD_CITY } from './dead-city';
import { HARBOR_DOCKS } from './harbor-docks';
import { OKORO_LAB } from './okoro-lab';
import { QUARANTINE_WARD } from './quarantine-ward';
import { RADIO_TOWER } from './radio-tower';
import type { StageDef, StageId } from './types';

export type { StageDef, StageId, Theme } from './types';

/** Campaign order. Add a stage by writing its StageDef and appending it here. */
export const STAGES: StageDef[] = [DEAD_CITY, RADIO_TOWER, QUARANTINE_WARD, HARBOR_DOCKS, OKORO_LAB];

export const stageById = (id: StageId) => STAGES.find((s) => s.id === id) ?? STAGES[0];
export const nextStage = (s: StageDef): StageDef | null => STAGES[STAGES.indexOf(s) + 1] ?? null;

/** World-px centre of the stage's goal compound. */
export const compoundCentre = (s: StageDef) => ({ x: (s.goal.i * CELL + 5.5) * T, y: (s.goal.j * CELL + 5.5) * T });
export const startPos = (s: StageDef) => ({ x: (s.start.x + 0.5) * T, y: (s.start.y + 0.5) * T });
/** Tile rect of the city block a piece hides in. */
export const pieceArea = ([i, j]: [number, number]) => [i * CELL, j * CELL, i * CELL + 8, j * CELL + 8] as const;
