import { PICKUP, WEAPONS } from '../config';
import { compass, toMetres } from '../core/math';
import { burst, flash } from './fx';
import { placeObjective, totalPieces } from './missions';
import { equipWeapon } from './player';
import { endGame } from './state';
import type { Game, Item } from './types';

/** Supplies within this distance glide into the player (only when they would be picked up). */
const MAGNET = { range: 70, speed: 340 };

const wanted = (g: Game, it: Item) =>
  it.type === 'ammo' || it.type === 'vial' || it.type === 'weapon' || (it.type === 'med' && g.p.hp < g.p.stats.maxHp);

function popup(g: Game, text: string, c: string) {
  g.popups.push({ x: g.p.x, y: g.p.y - 22, text, life: 0.9, max: 0.9, c });
}

export function updateItems(g: Game, dt: number) {
  const p = g.p, radio = g.hooks.radio, { story } = g.stage;
  for (const it of g.items) {
    let d = Math.hypot(it.x - p.x, it.y - p.y);
    if (d > PICKUP.radius && d < MAGNET.range && wanted(g, it)) {
      const step = Math.min(d, MAGNET.speed * dt);
      it.x += ((p.x - it.x) / d) * step; it.y += ((p.y - it.y) / d) * step;
      d -= step;
    }
    if (d > PICKUP.radius) continue;
    switch (it.type) {
      case 'ammo':
        p.ammo += g.diff.ammoPickup; it.gone = true;
        radio('Pickup', `+${g.diff.ammoPickup} rounds.`);
        popup(g, `+${g.diff.ammoPickup} AMMO`, '#ffb547');
        break;
      case 'med':
        if (p.hp < p.stats.maxHp) {
          p.hp = Math.min(p.stats.maxHp, p.hp + PICKUP.med); it.gone = true;
          radio('Pickup', `Field dressing. +${PICKUP.med} health.`);
          popup(g, `+${PICKUP.med} HP`, '#ff7b6e');
        }
        break;
      case 'vial':
        p.inf = Math.max(0, p.inf - p.stats.vial); it.gone = true;
        radio('Pickup', 'Suppressant vial. Infection pushed back.');
        popup(g, `−${p.stats.vial}% INFECTION`, '#b5d67a');
        break;
      case 'weapon': {
        const W = WEAPONS[it.w ?? 'shotgun'];
        equipWeapon(g, it.w ?? 'shotgun');
        it.gone = true;
        g.popups.push({ x: p.x, y: p.y - 30, text: `${W.name.toUpperCase()} +${W.ammo}`, life: 1.3, max: 1.3, c: '#ffd27a', big: true });
        break;
      }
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
        burst(g, it.x, it.y, '#ffd27a', 26, 170, 1.3);
        flash(g, it.x, it.y, 220, 0.6, '255,200,110');
        g.popups.push({ x: p.x, y: p.y - 30, text: `${g.stage.piece.noun.toUpperCase()} ${g.pieces}/${totalPieces(g)}`, life: 1.5, max: 1.5, c: '#ffd27a', big: true });
        break;
      }
      case 'goal':
        if (!g.boss.dead) {
          if (!it.warned) { it.warned = true; radio(story.lockedWho, story.locked); g.events.push({ type: 'locked' }); }
        } else { it.gone = true; endGame(g, 'win'); }
        break;
    }
    if (it.gone) g.events.push({ type: 'pickup', x: it.x, y: it.y, item: it.type });
  }
  g.items = g.items.filter((i) => !i.gone);
}
