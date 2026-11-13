/** Turns the simulation's event queue into sound, plus ambient groans and the low-health heartbeat. */
import { isBoss, isZombie } from '../config';
import { STREAK } from '../game/score';
import type { Game, GameEvent } from '../game/types';
import { music } from './music';
import { play, setListener } from './sfx';

let groanT = 2;
let heartT = 0;

function onEvent(e: GameEvent) {
  switch (e.type) {
    case 'shot': play('shot', { power: e.power }); break;
    case 'enemyShot': play(e.boss ? 'bossShot' : 'enemyShot', e); break;
    case 'acid': play('acid', e); break;
    case 'hit': play(isZombie(e.kind) ? 'hit' : 'hitHuman', e); break;
    case 'kill':
      if (isBoss(e.kind)) { play('killBig', e); music.duck(0.3, 2); }
      else play(isZombie(e.kind) ? 'killZombie' : 'killHuman', e);
      if (STREAK.popupAt.includes(e.streak)) play('streak', { streak: e.streak });
      break;
    case 'batSwing': play('bat'); break;
    case 'wallHit': play('ricochet', e); break;
    case 'hurt': play('hurt'); break;
    case 'pickup':
      if (e.item === 'piece') { play('piece'); music.duck(0.45, 1.2); }
      else if (e.item !== 'goal') play(e.item);
      break;
    case 'powerUp': play('powerUp'); break;
    case 'windup': play('windup', e); break;
    case 'charge': play('charge', e); break;
    case 'scream': play('scream', e); music.duck(0.5, 1.4); break;
    case 'locked': play('locked'); break;
  }
}

/** Call once per frame while a run is live, before the queue is cleared. */
export function soundFrame(g: Game, dt: number) {
  setListener(g.p.x, g.p.y);
  for (const e of g.events) onEvent(e);

  // A nearby zombie groans every few seconds.
  groanT -= dt;
  if (groanT <= 0) {
    groanT = 1.4 + Math.random() * 2.6;
    const near = g.enemies.filter((e) => isZombie(e.kind) && !isBoss(e.kind) && Math.hypot(e.x - g.p.x, e.y - g.p.y) < 620);
    const z = near[Math.floor(Math.random() * near.length)];
    if (z) play('groan', z);
  }

  // Heartbeat speeds up as health drops below 35.
  if (g.p.hp > 0 && g.p.hp < 35) {
    heartT -= dt;
    if (heartT <= 0) { heartT = 0.55 + (g.p.hp / 35) * 0.5; play('heartbeat'); }
  } else heartT = 0;
}
