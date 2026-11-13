import { ENEMY_BULLET, SPITTER, ZOMBIE_DROP, isBoss, isZombie } from '../config';
import { onScavKilled } from './firepower';
import { addCorpse, burst, flash, shake, splat, spray } from './fx';
import { STREAK, scoreKill } from './score';
import type { Enemy, Game } from './types';

export function enemyShot(g: Game, e: Enemy, a: number, dmg: number) {
  const speed = ENEMY_BULLET.speed * g.diff.enemyBulletSpeed, life = ENEMY_BULLET.life / g.diff.enemyBulletSpeed;
  const mx = e.x + Math.cos(a) * (e.r + 4), my = e.y + Math.sin(a) * (e.r + 4);
  g.bullets.push({ x: mx, y: my, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life, dmg, from: 'enemy' });
  e.flash = 0.06;
  flash(g, mx, my, 90, 0.07, '255,140,90');
  g.events.push({ type: 'enemyShot', x: e.x, y: e.y, boss: isBoss(e.kind) });
}

/** Spitter acid: a slow glob that adds infection on hit. */
export function acidShot(g: Game, e: Enemy, a: number) {
  const speed = SPITTER.speed * g.diff.enemyBulletSpeed, life = SPITTER.life / g.diff.enemyBulletSpeed;
  g.bullets.push({
    x: e.x + Math.cos(a) * (e.r + 4), y: e.y + Math.sin(a) * (e.r + 4),
    vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life, dmg: SPITTER.damage, inf: SPITTER.infection, acid: true, from: 'enemy',
  });
  g.events.push({ type: 'acid', x: e.x, y: e.y });
}

export function hurtPlayer(g: Game, dmg: number, inf: number) {
  const p = g.p, k = g.diff.enemyDamage;
  p.hp -= dmg * k; p.inf += inf * k; p.hurt = 0.25;
  shake(g, dmg * 0.4);
  burst(g, p.x, p.y, '#b3352c', 6);
  g.events.push({ type: 'hurt', dmg: dmg * k, inf: inf * k });
}

/** `a` is the hit direction, used for knockback. */
export function damageEnemy(g: Game, e: Enemy, dmg: number, a: number) {
  if (e.dead) return;
  e.hp -= dmg; e.hit = 0.08; e.alert = true;
  const boss = isBoss(e.kind), zombie = isZombie(e.kind);
  if (!boss) g.world.move(e, Math.cos(a) * 5, Math.sin(a) * 5);
  spray(g, e.x, e.y, a, zombie ? '#7c9a44' : '#c0392f', 6);
  if (e.hp > 0) {
    g.events.push({ type: 'hit', x: e.x, y: e.y, kind: e.kind });
    if (boss) shake(g, 0.8, 4);
    return;
  }

  e.dead = true;
  g.kills++;
  const points = scoreKill(g, e.kind);
  g.events.push({ type: 'kill', x: e.x, y: e.y, kind: e.kind, points, streak: g.streak });
  addCorpse(g, e, a);
  splat(g, e.x, e.y, a, zombie, e.r);
  spray(g, e.x, e.y, a, zombie ? '#8fb04c' : '#d24a3c', 10, 300, 0.5);
  if (STREAK.popupAt.includes(g.streak)) {
    g.popups.push({ x: g.p.x, y: g.p.y - 34, text: `${g.streak}× STREAK`, life: 1.1, max: 1.1, c: '#5fe3d0', big: true });
  }

  const r = g.rng();
  if (boss) {
    g.hooks.radio('Command', g.stage.story.bossDown);
    burst(g, e.x, e.y, zombie ? '#9db46a' : '#ffb547', 30 + e.r, 260, 1.6);
    flash(g, e.x, e.y, 260, 0.6, zombie ? '180,230,120' : '255,190,90');
    shake(g, 10, 12);
    g.popups.push({ x: e.x, y: e.y - e.r - 20, text: `+${points}`, life: 1.6, max: 1.6, c: '#ffb547', big: true });
    g.hooks.objective(g.stage.story.finalGoal);
  } else if (e.kind === 'scav') {
    onScavKilled(g);
    g.items.push({ type: r < 0.6 ? 'ammo' : r < 0.85 ? 'med' : 'vial', x: e.x, y: e.y });
  } else if (r < g.diff.zombieDropChance) {
    const u = r / g.diff.zombieDropChance;
    g.items.push({ type: u < ZOMBIE_DROP.ammo ? 'ammo' : u < ZOMBIE_DROP.med ? 'med' : 'vial', x: e.x, y: e.y });
  }
}

export function updateBullets(g: Game, dt: number) {
  const p = g.p, steps = 2;
  for (const b of g.bullets) {
    b.life -= dt;
    for (let s = 0; s < steps && b.life > 0; s++) {
      b.x += (b.vx * dt) / steps; b.y += (b.vy * dt) / steps;
      if (g.world.solidPx(b.x, b.y)) {
        b.life = 0;
        const back = Math.atan2(-b.vy, -b.vx);
        if (b.acid) burst(g, b.x, b.y, '#a6d84a', 6, 90);
        else {
          spray(g, b.x, b.y, back, '#ffd9a0', 4, 160, 0.9);
          burst(g, b.x, b.y, '#8f897c', 3, 60);
        }
        if (b.from === 'player') g.events.push({ type: 'wallHit', x: b.x, y: b.y, from: b.from });
        break;
      }
      if (b.from === 'player') {
        for (const e of g.enemies) {
          if (!e.dead && Math.hypot(e.x - b.x, e.y - b.y) < e.r + 3) {
            damageEnemy(g, e, b.dmg, Math.atan2(b.vy, b.vx));
            b.life = 0;
            break;
          }
        }
      } else if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + 3) {
        hurtPlayer(g, b.dmg, b.inf ?? 0);
        if (b.acid) burst(g, p.x, p.y, '#a6d84a', 8, 110);
        b.life = 0;
      }
    }
  }
  g.bullets = g.bullets.filter((b) => b.life > 0);
}
