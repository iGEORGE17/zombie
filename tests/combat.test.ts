import { describe, expect, it } from 'vitest';
import { DASH, DIFFICULTY, GRENADE, KIND, SPECIAL_POWER_MULT, T, WEAPONS, WEAPON_DROPS } from '../src/config';
import { mulberry32 } from '../src/core/rng';
import { mkEnemy } from '../src/game/enemies';
import { equipWeapon, updatePlayer, weaponInHand } from '../src/game/player';
import { newGame } from '../src/game/state';
import { update } from '../src/game/update';
import { Input } from '../src/input/input';
import { STAGES } from '../src/stages';
import { makeLevel } from '../src/world/level';

const levels = new Map(STAGES.map((s) => [s, makeLevel(s, true)]));

/** A quiet run: no horde, no items, player at the start (on a road). */
function setup(stage = STAGES[0], seed = 3) {
  const g = newGame(levels.get(stage)!, { radio() {}, objective() {}, end() {} },
    { diff: DIFFICULTY.standard, rng: mulberry32(seed), fxRng: mulberry32(seed + 1) });
  g.enemies = []; g.items = []; g.spawnT = Infinity;
  return g;
}

/** Fire one trigger pull straight east with no target. */
function pull(g: ReturnType<typeof setup>) {
  const input = new Input();
  input.aimMode = 'manual';
  g.cam.x = g.p.x - 400; g.cam.y = g.p.y - 300; g.cam.z = 1;
  input.mouse.x = 800; input.mouse.y = 300; // well east of the player
  input.keys.Space = true;
  g.p.cd = 0;
  updatePlayer(g, input, 0.001);
}

describe('dodge-dash', () => {
  it('bursts about speed × time along the movement direction, then cools down', () => {
    const g = setup(), input = new Input();
    const x0 = g.p.x;
    input.keys.KeyD = true;
    input.dashQueued = true;
    for (let t = 0; t < DASH.time + 0.02; t += 0.01) updatePlayer(g, input, 0.01);
    const moved = g.p.x - x0;
    expect(moved).toBeGreaterThan(DASH.speed * DASH.time * 0.8);
    expect(g.events.some((e) => e.type === 'dash')).toBe(true);
    // A second press during the cooldown does nothing.
    input.dashQueued = true;
    updatePlayer(g, input, 0.01);
    expect(g.p.dashT).toBeLessThanOrEqual(0);
    expect(input.dashQueued).toBe(false);
  });

  it('is stopped by walls', () => {
    const g = setup(), input = new Input();
    for (let i = 0; i < 40; i++) { input.dashQueued = true; g.p.dashCd = 0; input.keys.KeyW = true; for (let t = 0; t < 0.2; t += 0.01) updatePlayer(g, input, 0.01); }
    expect(g.world.hits(g.p.x, g.p.y, g.p.r)).toBe(false);
  });

  it('makes you untouchable for its invulnerability window', () => {
    const g = setup(), input = new Input();
    input.dashQueued = true;
    updatePlayer(g, input, 0.001);
    g.bullets.push({ x: g.p.x, y: g.p.y, vx: 0, vy: 0, life: 1, dmg: 20, from: 'enemy' });
    update(g, new Input(), 0.001);
    expect(g.p.hp).toBe(100);
    g.p.iframes = 0;
    g.bullets.push({ x: g.p.x, y: g.p.y, vx: 0, vy: 0, life: 1, dmg: 20, from: 'enemy' });
    update(g, new Input(), 0.001);
    expect(g.p.hp).toBeLessThan(100);
  });
});

describe('weapons', () => {
  it('a crate equips its weapon; the same one tops up, a different one replaces', () => {
    const g = setup();
    g.items.push({ type: 'weapon', w: 'shotgun', x: g.p.x, y: g.p.y });
    update(g, new Input(), 0.01);
    expect(g.p.special).toEqual({ id: 'shotgun', ammo: WEAPONS.shotgun.ammo });
    expect(weaponInHand(g)).toBe('shotgun');
    equipWeapon(g, 'shotgun');
    expect(g.p.special?.ammo).toBe(WEAPONS.shotgun.ammo * 2);
    equipWeapon(g, 'smg');
    expect(g.p.special).toEqual({ id: 'smg', ammo: WEAPONS.smg.ammo });
  });

  it('Q swaps to the pistol and back; an empty special falls back to the pistol', () => {
    const g = setup(), input = new Input();
    equipWeapon(g, 'launcher');
    input.swapQueued = true;
    updatePlayer(g, input, 0.001);
    expect(weaponInHand(g)).toBe('pistol');
    input.swapQueued = true;
    updatePlayer(g, input, 0.001);
    expect(weaponInHand(g)).toBe('launcher');
    g.p.special!.ammo = 1;
    const ammo = g.p.ammo;
    pull(g);
    expect(g.p.special).toBeNull();
    expect(weaponInHand(g)).toBe('pistol');
    expect(g.p.ammo).toBe(ammo); // the grenade came from the launcher, not the pistol
  });

  it('the shotgun fires a 7-pellet fan that only reaches short range', () => {
    const g = setup();
    equipWeapon(g, 'shotgun');
    pull(g);
    const pellets = g.bullets.filter((b) => b.from === 'player');
    expect(pellets).toHaveLength(WEAPONS.shotgun.shots);
    const reach = Math.max(...pellets.map((b) => Math.hypot(b.vx, b.vy) * b.life));
    expect(reach).toBeLessThan(12 * T);
  });

  it('out of shotgun reach, holding fire uses the pistol instead of wasting shells', () => {
    const g = setup();
    equipWeapon(g, 'shotgun');
    const far = mkEnemy(g.rng, g.diff, 'walker', g.p.x + 13 * T, g.p.y);
    const input = new Input();
    input.keys.Space = true;
    g.enemies.push(far);
    const ammo = g.p.ammo;
    g.p.cd = 0;
    updatePlayer(g, input, 0.001);
    expect(g.p.target).toBe(far);
    expect(g.p.special?.ammo).toBe(WEAPONS.shotgun.ammo);
    expect(g.p.ammo).toBe(ammo - 1);
    far.x = g.p.x + 4 * T;
    g.p.cd = 0;
    updatePlayer(g, input, 0.001);
    expect(g.p.special?.ammo).toBe(WEAPONS.shotgun.ammo - 1);
  });

  it('flames pierce through several enemies in a line', () => {
    const g = setup();
    g.p.ang = 0;
    for (let k = 0; k < 3; k++) g.enemies.push(mkEnemy(g.rng, g.diff, 'brute', g.p.x + 40 + k * 22, g.p.y));
    g.bullets.push({ x: g.p.x + 30, y: g.p.y, vx: 330, vy: 0, life: 0.42, dmg: 9, from: 'player', flame: true, pierce: 4 });
    for (let t = 0; t < 0.4; t += 0.01) update(g, new Input(), 0.01);
    expect(g.enemies.filter((e) => e.hp < KIND.brute.hp).length).toBe(3);
  });

  it('a grenade explodes on landing: damage inside the blast, none outside, never to you', () => {
    const g = setup();
    const near = mkEnemy(g.rng, g.diff, 'brute', g.p.x + 200, g.p.y);
    const far = mkEnemy(g.rng, g.diff, 'brute', g.p.x + 200 + GRENADE.radius + 60, g.p.y);
    g.enemies.push(near, far);
    g.p.x = near.x + 10; // standing in the blast yourself
    g.bullets.push({ x: near.x, y: near.y, vx: 0, vy: 0, life: 0.01, dmg: GRENADE.damage, from: 'player', grenade: true, lob: { sx: near.x, sy: near.y, tx: near.x, ty: near.y, T: 0.01 } });
    update(g, new Input(), 0.02);
    expect(near.hp).toBeLessThan(KIND.brute.hp);
    expect(far.hp).toBe(KIND.brute.hp);
    expect(g.p.hp).toBe(100);
    expect(g.events.some((e) => e.type === 'boom')).toBe(true);
  });

  it('firepower raises special-weapon damage', () => {
    const g = setup();
    equipWeapon(g, 'smg');
    pull(g);
    const base = g.bullets[g.bullets.length - 1].dmg;
    g.p.power = 4;
    pull(g);
    expect(g.bullets[g.bullets.length - 1].dmg).toBeCloseTo(base * SPECIAL_POWER_MULT[4]);
  });
});

describe('weapon crates', () => {
  it.each(STAGES.map((s) => [s.name, s] as const))('%s places its crates with only its own weapons', (_, stage) => {
    const g = newGame(levels.get(stage)!, { radio() {}, objective() {}, end() {} }, { diff: DIFFICULTY.standard, rng: mulberry32(9) });
    const crates = g.items.filter((i) => i.type === 'weapon');
    expect(crates).toHaveLength(WEAPON_DROPS.crates);
    for (const c of crates) expect(stage.weapons).toContain(c.w);
  });
});
