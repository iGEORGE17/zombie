import { mulberry32 } from '../core/rng';
import type { StageDef } from '../stages';
import { bake, type Layers } from './bake';
import { buildCity } from './city';
import { World } from './world';

export interface Level {
  stage: StageDef;
  world: World;
  /** Null when running headless (tests). */
  layers: Layers | null;
}

/** Generate the stage's city from its seed. `headless` skips the canvas art (tests). */
export function makeLevel(stage: StageDef, headless = false): Level {
  const r = mulberry32(stage.seed);
  const city = buildCity(r, { goal: stage.goal, ...stage.city });
  return { stage, world: new World(city), layers: headless ? null : bake(city, r, stage.theme, stage.goal) };
}
