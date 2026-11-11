import { T, TAU } from '../config';
import { range } from '../core/rng';
import { compoundCentre } from '../stages';
import type { Game } from './types';

export const totalPieces = (g: Game) => g.stage.pieces.length;

/**
 * Put out the next objective: the next piece with an (offset) search zone around it,
 * or, once every piece is found, the goal item in the compound (unlocked by killing the boss).
 */
export function placeObjective(g: Game) {
  const { stage } = g;
  if (g.pieces < totalPieces(g)) {
    const pp = g.piecePos[g.pieces];
    g.items.push({ type: 'piece', x: pp.x, y: pp.y, n: g.pieces });
    const a = range(g.rng, 0, TAU), d = range(g.rng, 1, 4) * T;
    g.zone = { x: pp.x + Math.cos(a) * d, y: pp.y + Math.sin(a) * d, r: 6 * T };
    g.goal = stage.story.pieceGoal(g.pieces + 1);
  } else {
    const c = compoundCentre(stage);
    g.zone = { x: c.x, y: c.y, r: 3 * T };
    g.items.push({ type: 'goal', x: c.x, y: c.y });
    g.goal = stage.story.bossGoal;
  }
  g.hooks.objective(g.goal);
}
