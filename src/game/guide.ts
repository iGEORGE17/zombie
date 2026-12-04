import { MAX_POWER, T } from '../config';
import { compass, toMetres } from '../core/math';
import { compoundCentre } from '../stages';
import { killsToNextLevel } from './firepower';
import { totalPieces } from './missions';
import type { Game, Item, ItemType } from './types';

export interface Hint { text: string; urgent: boolean }

const dist = (g: Game, x: number, y: number) => Math.hypot(x - g.p.x, y - g.p.y);
/** "42 m north-east" from the player. */
const where = (g: Game, x: number, y: number) => `${toMetres(dist(g, x, y))} m ${compass(x - g.p.x, y - g.p.y)}`;

function nearest(g: Game, type: ItemType): Item | null {
  let best: Item | null = null, bd = Infinity;
  for (const it of g.items) {
    if (it.type !== type) continue;
    const d = dist(g, it.x, it.y);
    if (d < bd) { bd = d; best = it; }
  }
  return best;
}

/**
 * What the player should do next. Survival problems win over the objective;
 * otherwise it walks them through the current stage with live distances and directions.
 */
export function nextHint(g: Game, touch = false, behind = false): Hint {
  const p = g.p;

  if (p.inf >= 70) {
    const v = nearest(g, 'vial');
    return { urgent: true, text: v ? `Infection critical! Grab a green suppressant vial: nearest is ${where(g, v.x, v.y)}.` : 'Infection critical! Zombies sometimes drop green vials.' };
  }
  if (p.hp <= 35) {
    const m = nearest(g, 'med');
    return { urgent: true, text: m ? `Low health! Pick up a field dressing (white box, red cross): nearest is ${where(g, m.x, m.y)}.` : 'Low health! Keep your distance and shoot from range.' };
  }
  if (p.ammo === 0) {
    const a = nearest(g, 'ammo');
    return { urgent: true, text: `Out of ammo, you're swinging the bat. ${a ? `Nearest ammo crate: ${where(g, a.x, a.y)}.` : 'Scavengers drop ammo.'}` };
  }
  if (p.inf >= 45) {
    const v = nearest(g, 'vial');
    if (v && dist(g, v.x, v.y) < 15 * T) return { urgent: false, text: `Infection rising. A green vial is ${where(g, v.x, v.y)}.` };
  }

  if (g.t < 6) {
    return {
      urgent: false,
      text: touch
        ? 'Drag the left stick to move. You fire automatically at the nearest enemy.'
        : behind
          ? 'WASD moves, the mouse turns you. Click or hold Space to shoot; aim near a zombie and it locks on.'
          : 'Move with WASD. Hold Space or the mouse to shoot; auto-aim locks onto the nearest enemy.',
    };
  }

  const { story } = g.stage;
  if (g.t < 13 && g.p.power === 0) return { urgent: false, text: story.tip };
  if (g.t < 19 && p.dashCd <= 0) {
    return {
      urgent: false,
      text: touch ? 'Tap DASH to dodge through bites, bullets and fire.' : 'Press Shift or E (or right-click) to dash: you dodge through bites, bullets and fire.',
    };
  }

  const h = objectiveHint(g);
  // With only the pistol, point out a weapon crate when one is close.
  const crate = p.special ? null : nearest(g, 'weapon');
  if (crate && dist(g, crate.x, crate.y) < 10 * T) h.text += ` Weapon crate ${where(g, crate.x, crate.y)}.`;
  return h;
}

/** Walks the player through the stage: search zone, piece, boss, goal. */
function objectiveHint(g: Game): Hint {
  const p = g.p, { story, piece, boss } = g.stage;
  const total = totalPieces(g);
  if (g.pieces < total) {
    const it = g.items.find((i) => i.type === 'piece');
    const z = g.zone;
    if (it && z) {
      const n = g.pieces + 1, Noun = piece.noun[0].toUpperCase() + piece.noun.slice(1);
      if (dist(g, it.x, it.y) < 5 * T) return { urgent: false, text: `${Noun} ${n} is right here, ${where(g, it.x, it.y)}. Walk over the ${piece.look}.` };
      if (dist(g, z.x, z.y) < z.r) return { urgent: false, text: `You're in the search zone. ${Noun} ${n} is ${where(g, it.x, it.y)}; look for the glow.` };
      return { urgent: false, text: `Head to the amber search zone, ${where(g, z.x, z.y)}. ${Noun} ${n} of ${total} is inside.` };
    }
  }

  const c = compoundCentre(g.stage);
  if (!g.boss.dead) {
    const power = p.power >= MAX_POWER ? 'Firepower is maxed.' : `Firepower Lv ${p.power}/${MAX_POWER}: ${killsToNextLevel(g)} more Ash Crew kill${killsToNextLevel(g) === 1 ? '' : 's'} to power up.`;
    if (g.boss.alert && dist(g, g.boss.x, g.boss.y) < 12 * T) return { urgent: false, text: `${story.fightHint} ${power}` };
    const Boss = boss.name[0].toUpperCase() + boss.name.slice(1);
    return { urgent: false, text: `${story.goalHint}, ${where(g, c.x, c.y)}. ${Boss} is waiting there. ${power}` };
  }
  return { urgent: false, text: `${story.finalHint}, ${where(g, c.x, c.y)}.` };
}
