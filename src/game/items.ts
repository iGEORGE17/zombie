import { PICKUP, PLAYER } from '../config';
import { compass, toMetres } from '../core/math';
import { placeObjective, totalPieces } from './missions';
import { endGame } from './state';
import type { Game } from './types';

export function updateItems(g: Game) {
  const p = g.p, radio = g.hooks.radio, { story } = g.stage;
  for (const it of g.items) {
    if (Math.hypot(it.x - p.x, it.y - p.y) > PICKUP.radius) continue;
    switch (it.type) {
      case 'ammo':
        p.ammo += g.diff.ammoPickup; it.gone = true;
        radio('Pickup', `+${g.diff.ammoPickup} rounds.`);
        break;
      case 'med':
        if (p.hp < PLAYER.hp) {
          p.hp = Math.min(PLAYER.hp, p.hp + PICKUP.med); it.gone = true;
          radio('Pickup', `Field dressing. +${PICKUP.med} health.`);
        }
        break;
      case 'vial':
        p.inf = Math.max(0, p.inf - PICKUP.vial); it.gone = true;
        radio('Pickup', 'Suppressant vial. Infection pushed back.');
        break;
      case 'piece': {
        it.gone = true;
        g.pieces++;
        radio(story.pieceLabel(g.pieces, totalPieces(g)), g.stage.pieces[it.n ?? 0].text, 'journal');
        placeObjective(g);
        if (g.pieces < totalPieces(g) && g.zone) {
          const dx = g.zone.x - p.x, dy = g.zone.y - p.y;
          radio('Command', `Next search zone is about ${toMetres(Math.hypot(dx, dy))} m ${compass(dx, dy)}. Expect resistance.`);
        } else radio('Command', story.allFound);
        p.inf = Math.max(0, p.inf - PICKUP.pageCure);
        break;
      }
      case 'goal':
        if (!g.boss.dead) {
          if (!it.warned) { it.warned = true; radio(story.lockedWho, story.locked); }
        } else { it.gone = true; endGame(g, 'win'); }
        break;
    }
  }
  g.items = g.items.filter((i) => !i.gone);
}
