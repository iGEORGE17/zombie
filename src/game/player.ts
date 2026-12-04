import { BAT, DASH, FIREPOWER, FLAMER, GRENADE, GUN, PLAYER, SHORT_RANGE, SPECIAL_POWER_MULT, WEAPONS, type WeaponId } from '../config';
import { angleDiff } from '../core/math';
import { range } from '../core/rng';
import type { Input } from '../input/input';
import { screenToWorld } from './camera';
import { damageEnemy } from './combat';
import { burst, ejectCasing, flash, shake } from './fx';
import { addHazard } from './hazards';
import type { Enemy, Game } from './types';

/** How close (world px) the cursor must be to an enemy to hand-pick it over the auto target. */
const PICK_RADIUS = 48;

/**
 * Auto-aim target: an enemy the cursor is pointing at (manual pick) if any,
 * otherwise the nearest enemy in range with line of sight.
 */
export function pickTarget(g: Game, input: Input): Enemy | null {
  const p = g.p, { x: cx, y: cy } = screenToWorld(g.cam, input.mouse.x, input.mouse.y);
  let nearest: Enemy | null = null, nd = PLAYER.autoAimRange;
  let picked: Enemy | null = null, pd = Infinity;
  for (const e of g.enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d >= PLAYER.autoAimRange || !g.world.los(p.x, p.y, e.x, e.y)) continue;
    if (d < nd) { nd = d; nearest = e; }
    if (!input.touchMode) {
      const dc = Math.hypot(e.x - cx, e.y - cy);
      if (dc < PICK_RADIUS + e.r && dc < pd) { pd = dc; picked = e; }
    }
  }
  return picked ?? nearest;
}

/** Behind view: half-angle (rad) of the cone round your facing in which auto-aim helps. */
export const AHEAD_CONE = 0.45;

/**
 * Behind view, mouse-look: lock onto the enemy closest to where you're looking, inside the cone,
 * in range and in sight. Nothing there: you shoot straight along your facing.
 */
export function pickAhead(g: Game, yaw: number): Enemy | null {
  const p = g.p;
  let best: Enemy | null = null, bs = Infinity;
  for (const e of g.enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    if (d >= PLAYER.autoAimRange) continue;
    const off = Math.abs(angleDiff(Math.atan2(e.y - p.y, e.x - p.x), yaw));
    if (off > AHEAD_CONE + Math.atan2(e.r, Math.max(1, d))) continue;
    const score = off + (d / PLAYER.autoAimRange) * 0.25;
    if (score < bs && g.world.los(p.x, p.y, e.x, e.y)) { bs = score; best = e; }
  }
  return best;
}

/** The weapon in hand: the special if one is carried and selected, otherwise the pistol. */
export const weaponInHand = (g: Game): WeaponId | 'pistol' =>
  g.p.special && g.p.useSpecial ? g.p.special.id : 'pistol';

/** Pick up a special weapon: same one tops up its ammo, a different one replaces it. Either way it's equipped. */
export function equipWeapon(g: Game, id: WeaponId) {
  const p = g.p;
  if (p.special?.id === id) p.special.ammo += WEAPONS[id].ammo;
  else p.special = { id, ammo: WEAPONS[id].ammo };
  p.useSpecial = true;
  g.events.push({ type: 'equip', weapon: id });
}

export function updatePlayer(g: Game, input: Input, dt: number) {
  const p = g.p;
  const mv = input.move();
  const ox = p.x, oy = p.y;

  // Dodge-dash: a burst along the stick/keys (or the aim when standing still), briefly untouchable.
  p.dashCd = Math.max(0, p.dashCd - dt);
  p.iframes = Math.max(0, p.iframes - dt);
  if (input.dashQueued) {
    input.dashQueued = false;
    if (p.dashCd <= 0 && p.dashT <= 0) {
      p.dashAng = mv.len > 0.2 ? Math.atan2(mv.y, mv.x) : p.ang;
      p.dashT = DASH.time; p.iframes = DASH.iframes; p.dashCd = p.stats.dashCd;
      burst(g, p.x, p.y, '#8f897c', 8, 90);
      g.events.push({ type: 'dash', x: p.x, y: p.y });
    }
  }
  if (p.dashT > 0) {
    p.dashT -= dt;
    g.world.move(p, Math.cos(p.dashAng) * DASH.speed * dt, Math.sin(p.dashAng) * DASH.speed * dt);
    g.ghosts.push({ x: p.x, y: p.y, ang: p.ang, life: 0.22 });
  } else {
    g.world.move(p, mv.x * p.stats.speed * dt, mv.y * p.stats.speed * dt);
    // Walking velocity only: a dash breaks the pattern the Ash Crew are leading.
    if (dt > 0) {
      const k = 1 - Math.exp(-dt * 10);
      p.vx += ((p.x - ox) / dt - p.vx) * k;
      p.vy += ((p.y - oy) / dt - p.vy) * k;
    }
  }
  p.step += Math.hypot(p.x - ox, p.y - oy) * 0.11;

  if (input.swapQueued) {
    input.swapQueued = false;
    if (p.special) {
      p.useSpecial = !p.useSpecial;
      g.events.push({ type: 'equip', weapon: weaponInHand(g) });
    }
  }

  // Aim: auto-aim by default (always on touch); manual mode aims at the cursor.
  const auto = input.touchMode || input.aimMode === 'auto';
  if (input.behind) {
    // Mouse-look aims along your facing, with a lock inside a cone ahead. Touch locks the nearest
    // enemy all round, and the view swings toward it (or toward where you walk).
    p.target = !auto ? null : input.touchMode ? pickTarget(g, input) : pickAhead(g, input.yaw);
    p.ang = p.target ? Math.atan2(p.target.y - p.y, p.target.x - p.x) : input.yaw;
    if (input.touchMode && dt > 0) {
      const want = p.target ? p.ang : mv.len > 0.2 ? Math.atan2(mv.y, mv.x) : input.yaw;
      const turn = Math.atan2(Math.sin(want - input.yaw), Math.cos(want - input.yaw));
      input.yaw += turn * Math.min(1, dt * (p.target ? 3 : 1.6 * mv.len));
    }
  } else {
    p.target = auto ? pickTarget(g, input) : null;
    if (p.target) {
      p.ang = Math.atan2(p.target.y - p.y, p.target.x - p.x);
    } else if (input.touchMode) {
      if (mv.len > 0.2) p.ang = Math.atan2(mv.y, mv.x);
    } else {
      const m = screenToWorld(g.cam, input.mouse.x, input.mouse.y);
      p.ang = Math.atan2(m.y - p.y, m.x - p.x);
    }
  }

  p.cd -= dt;
  p.swing = Math.max(0, p.swing - dt);
  p.hurt = Math.max(0, p.hurt - dt);
  // Touch auto-fires at the auto-aim target (in range and in sight), so a phone player only steers.
  const t = p.target, autoFire = input.touchMode && t !== null && !input.firing;
  if ((input.firing || autoFire) && p.cd <= 0) {
    const w = weaponInHand(g);
    if (w !== 'pistol' && !(outOfReach(g, w) && p.ammo > 0)) fireSpecial(g, w);
    else if (p.ammo > 0) fireGun(g);
    // Out of rounds: auto-fire only swings the bat once the target is within reach.
    else if (!autoFire || (t && Math.hypot(t.x - p.x, t.y - p.y) < BAT.range + t.r + 6)) swingBat(g);
  }
}

/** Is the auto-aim target too far for this short-range special? (Then the pistol fires instead.) */
function outOfReach(g: Game, w: WeaponId) {
  const share = SHORT_RANGE[w], t = g.p.target;
  if (!share || !t) return false;
  const W = WEAPONS[w];
  return Math.hypot(t.x - g.p.x, t.y - g.p.y) - t.r > W.speed * W.life * share;
}

/** Muzzle flash, light, recoil and the shot event shared by every gun. */
function muzzle(g: Game, weapon: WeaponId | 'pistol', kick: number, light: number, brass: boolean) {
  const p = g.p, mx = p.x + Math.cos(p.ang) * 22, my = p.y + Math.sin(p.ang) * 22;
  if (weapon !== 'flamer') {
    g.fx.push({ x: mx, y: my, vx: 0, vy: 0, life: 0.05, max: 0.05, c: '#ffe2a0', s: 6 + p.power });
    p.flash = 0.06;
  }
  flash(g, mx, my, light, 0.07, weapon === 'flamer' ? '255,140,50' : '255,200,120');
  if (brass) ejectCasing(g, p.x + Math.cos(p.ang) * 8, p.y + Math.sin(p.ang) * 8, p.ang);
  g.cam.kx -= Math.cos(p.ang) * kick; g.cam.ky -= Math.sin(p.ang) * kick;
  shake(g, Math.min(4, kick * 0.3), 4);
  g.events.push({ type: 'shot', x: p.x, y: p.y, power: p.power, weapon });
}

/** One pistol pull: 1 round of ammo, 1–3 bullets fanned out depending on firepower. */
function fireGun(g: Game) {
  const p = g.p, lv = FIREPOWER.levels[p.power];
  p.ammo--;
  p.cd = lv.cooldown;
  for (let i = 0; i < lv.shots; i++) {
    const a = p.ang + (i - (lv.shots - 1) / 2) * lv.fan + range(g.rng, -GUN.spread, GUN.spread);
    g.bullets.push({
      x: p.x + Math.cos(a) * GUN.muzzle, y: p.y + Math.sin(a) * GUN.muzzle,
      vx: Math.cos(a) * GUN.speed, vy: Math.sin(a) * GUN.speed, life: GUN.life, dmg: lv.damage, from: 'player',
    });
  }
  muzzle(g, 'pistol', 2.5 + p.power * 0.6, 150 + p.power * 15, true);
}

/** Special weapons: one unit of ammo per pull; back to the pistol when empty. */
function fireSpecial(g: Game, id: WeaponId) {
  const p = g.p, W = WEAPONS[id], sp = p.special!;
  sp.ammo--;
  p.cd = W.cooldown;
  const dmg = W.damage * SPECIAL_POWER_MULT[p.power];

  if (id === 'launcher') {
    // Lob a grenade at the target (or straight ahead), capped at its range.
    const t = p.target, d = t ? Math.min(GRENADE.range, Math.hypot(t.x - p.x, t.y - p.y)) : GRENADE.range * 0.7;
    const tx = p.x + Math.cos(p.ang) * d, ty = p.y + Math.sin(p.ang) * d;
    g.bullets.push({
      x: p.x, y: p.y, vx: 0, vy: 0, life: GRENADE.flight, dmg: GRENADE.damage * Math.sqrt(SPECIAL_POWER_MULT[p.power]), from: 'player', grenade: true,
      lob: { sx: p.x, sy: p.y, tx, ty, T: GRENADE.flight },
    });
    muzzle(g, id, W.kick, 170, false);
  } else {
    for (let i = 0; i < W.shots; i++) {
      const a = p.ang + (i - (W.shots - 1) / 2) * W.fan + range(g.rng, -W.spread, W.spread);
      const v = W.speed * (id === 'shotgun' ? range(g.rng, 0.85, 1.1) : 1);
      g.bullets.push({
        x: p.x + Math.cos(a) * GUN.muzzle, y: p.y + Math.sin(a) * GUN.muzzle,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: W.life, dmg, from: 'player',
        knock: W.knock || undefined, pierce: W.pierce || undefined, flame: id === 'flamer' || undefined,
      });
    }
    if (id === 'flamer' && ++p.flameN % FLAMER.poolEvery === 0) {
      // A small fire pool where the stream lands (burns zombies, not you while you keep moving).
      const reach = W.speed * W.life * 0.8;
      const fx = p.x + Math.cos(p.ang) * reach, fy = p.y + Math.sin(p.ang) * reach;
      if (!g.world.solidPx(fx, fy)) addHazard(g, 'fire', fx, fy, FLAMER.poolRadius, false);
    }
    muzzle(g, id, W.kick, id === 'shotgun' ? 230 : id === 'flamer' ? 120 : 140, id !== 'flamer');
  }
  if (sp.ammo <= 0) {
    p.special = null;
    p.useSpecial = false;
    g.events.push({ type: 'equip', weapon: 'pistol' });
  }
}

function swingBat(g: Game) {
  const p = g.p;
  p.cd = BAT.cooldown;
  p.swing = BAT.swing;
  g.events.push({ type: 'batSwing', x: p.x, y: p.y });
  for (const e of g.enemies) {
    const dx = e.x - p.x, dy = e.y - p.y;
    if (Math.hypot(dx, dy) < BAT.range + e.r && angleDiff(Math.atan2(dy, dx), p.ang) < BAT.arc) damageEnemy(g, e, BAT.damage, p.ang);
  }
}
