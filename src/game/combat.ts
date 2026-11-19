import { BLOATER, ENEMY_BULLET, GRENADE, MOLOTOV, SPITTER, WEAPON_DROPS, ZOMBIE_DROP, isAshCrew, isBoss, isZombie } from '../config';
import { onScavKilled } from './firepower';
import { addCorpse, burst, flash, shake, splat, spray } from './fx';
import { addHazard } from './hazards';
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

/** Spitter acid: a slow glob that adds infection on hit. `quiet` skips the sound cue (novas fire many at once). */
export function acidShot(g: Game, e: Enemy, a: number, quiet = false) {
  const speed = SPITTER.speed * g.diff.enemyBulletSpeed, life = SPITTER.life / g.diff.enemyBulletSpeed;
  g.bullets.push({
    x: e.x + Math.cos(a) * (e.r + 4), y: e.y + Math.sin(a) * (e.r + 4),
    vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life, dmg: SPITTER.damage, inf: SPITTER.infection, acid: true, from: 'enemy',
  });
  if (!quiet) g.events.push({ type: 'acid', x: e.x, y: e.y });
}

/** Lob a molotov from `e` to land at (tx, ty), where it bursts into fire. Flies over walls. */
export function lobMolotov(g: Game, e: Enemy, tx: number, ty: number) {
  const T = MOLOTOV.flight / g.diff.enemyBulletSpeed;
  g.bullets.push({ x: e.x, y: e.y, vx: 0, vy: 0, life: T, dmg: 0, from: 'enemy', lob: { sx: e.x, sy: e.y, tx, ty, T } });
}

/** A bloater pops: acid cloud where it stood. */
export function burstBloater(g: Game, e: Enemy) {
  addHazard(g, 'acid', e.x, e.y, BLOATER.burstRadius);
  burst(g, e.x, e.y, '#b6d84a', 22, 200, 1.4);
  shake(g, 2.5);
  g.events.push({ type: 'burst', x: e.x, y: e.y });
}

/** `quiet`: damage over time (hazards), so no shake, splatter or hurt cue per tick. */
export function hurtPlayer(g: Game, dmg: number, inf: number, quiet = false) {
  const p = g.p, k = g.diff.enemyDamage;
  // Dodge-dash: untouchable by hits (hazards still tick, quietly).
  if (p.iframes > 0 && !quiet) return;
  p.hp -= dmg * k; p.inf += inf * k;
  if (quiet) { p.hurt = Math.max(p.hurt, 0.12); return; }
  p.hurt = 0.25;
  shake(g, dmg * 0.4);
  burst(g, p.x, p.y, '#b3352c', 6);
  g.events.push({ type: 'hurt', dmg: dmg * k, inf: inf * k });
}

/** Grenade blast: area damage falling off toward the edge, knocking enemies outward. Never hurts the player. */
export function explode(g: Game, x: number, y: number, dmg: number, r = GRENADE.radius) {
  for (const e of g.enemies) {
    const d = Math.hypot(e.x - x, e.y - y);
    if (e.dead || d > r + e.r) continue;
    damageEnemy(g, e, dmg * (1 - 0.5 * Math.min(1, d / r)), Math.atan2(e.y - y, e.x - x), 18);
  }
  burst(g, x, y, '#ffb347', 30, 320, 1.5);
  burst(g, x, y, '#6b625a', 16, 140, 2);
  flash(g, x, y, r * 3, 0.4, '255,170,80');
  shake(g, 8, 10);
  if (g.decals.length < 400) g.decals.push({ x, y, r: r * 0.55, c: 'rgba(15,12,10,.5)' });
  g.events.push({ type: 'boom', x, y });
}

/** `a` is the hit direction, used for knockback; `knock` adds extra push (shotgun, blasts). */
export function damageEnemy(g: Game, e: Enemy, dmg: number, a: number, knock = 0) {
  if (e.dead) return;
  e.hp -= dmg; e.hit = 0.08; e.alert = true;
  const boss = isBoss(e.kind), zombie = isZombie(e.kind);
  if (!boss) g.world.move(e, Math.cos(a) * (5 + knock), Math.sin(a) * (5 + knock));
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

  if (e.kind === 'bloater') burstBloater(g, e);
  const r = g.rng();
  if (boss) {
    g.hooks.radio('Command', g.stage.story.bossDown);
    burst(g, e.x, e.y, zombie ? '#9db46a' : '#ffb547', 30 + e.r, 260, 1.6);
    flash(g, e.x, e.y, 260, 0.6, zombie ? '180,230,120' : '255,190,90');
    shake(g, 10, 12);
    g.popups.push({ x: e.x, y: e.y - e.r - 20, text: `+${points}`, life: 1.6, max: 1.6, c: '#ffb547', big: true });
    g.hooks.objective(g.stage.story.finalGoal);
  } else if (isAshCrew(e.kind)) {
    onScavKilled(g);
    const ws = g.stage.weapons;
    if (ws.length && g.rng() < WEAPON_DROPS.ashCrewChance) g.items.push({ type: 'weapon', w: ws[Math.floor(r * ws.length)], x: e.x, y: e.y });
    else g.items.push({ type: r < 0.6 ? 'ammo' : r < 0.85 ? 'med' : 'vial', x: e.x, y: e.y });
  } else if (r < g.diff.zombieDropChance) {
    const u = r / g.diff.zombieDropChance;
    g.items.push({ type: u < ZOMBIE_DROP.ammo ? 'ammo' : u < ZOMBIE_DROP.med ? 'med' : 'vial', x: e.x, y: e.y });
  }
}

export function updateBullets(g: Game, dt: number) {
  const p = g.p, steps = 2;
  for (const b of g.bullets) {
    b.life -= dt;
    if (b.lob) {
      const L = b.lob, k = Math.min(1, 1 - b.life / L.T);
      b.x = L.sx + (L.tx - L.sx) * k; b.y = L.sy + (L.ty - L.sy) * k;
      if (b.life <= 0 && b.grenade) explode(g, L.tx, L.ty, b.dmg);
      else if (b.life <= 0) {
        addHazard(g, 'fire', L.tx, L.ty);
        burst(g, L.tx, L.ty, '#ffb347', 16, 180);
        g.events.push({ type: 'glass', x: L.tx, y: L.ty });
      }
      continue;
    }
    for (let s = 0; s < steps && b.life > 0; s++) {
      b.x += (b.vx * dt) / steps; b.y += (b.vy * dt) / steps;
      if (g.world.opaquePx(b.x, b.y)) {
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
          if (e.dead || b.hits?.includes(e) || Math.hypot(e.x - b.x, e.y - b.y) >= e.r + (b.flame ? 8 : 3)) continue;
          damageEnemy(g, e, b.dmg, Math.atan2(b.vy, b.vx), b.knock ?? 0);
          // Flames pass through a few enemies; everything else stops at the first.
          if (b.pierce && b.pierce > 0) { b.pierce--; (b.hits ??= []).push(e); continue; }
          b.life = 0;
          break;
        }
        if (b.life <= 0) break;
      } else if (Math.hypot(p.x - b.x, p.y - b.y) < p.r + 3) {
        hurtPlayer(g, b.dmg, b.inf ?? 0);
        if (b.acid) burst(g, p.x, p.y, '#a6d84a', 8, 110);
        b.life = 0;
      }
    }
  }
  g.bullets = g.bullets.filter((b) => b.life > 0);
}
