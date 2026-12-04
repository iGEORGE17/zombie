import * as THREE from 'three';
import { WEAPONS, isHuman } from '../config';
import { reducedMotion } from '../core/env';
import { hazardRadius } from '../game/hazards';
import type { Game, Item } from '../game/types';
import { drawItem, drawMuzzle } from '../render/draw';
import { lightLevel } from '../render/lighting';
import { canvasTexture, groundQuad, ringGeometry, rgba, softDisc, tmp, U } from './util';

/**
 * Everything that isn't a character or the city: bullets, flames, acid, sparks and blood, brass,
 * pools, telegraph rings, pickups, contact shadows. Each is a pooled InstancedMesh, refilled from
 * the game state every frame, so the cost doesn't grow with how busy the fight gets.
 */

type Blend = 'add' | 'normal';

class Pool {
  readonly mesh: THREE.InstancedMesh;
  n = 0;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, readonly cap: number, parent: THREE.Object3D, order = 0) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, new THREE.Color());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    parent.add(this.mesh);
  }
  push(m: THREE.Matrix4, r: number, g: number, b: number) {
    if (this.n >= this.cap) return;
    this.mesh.setMatrixAt(this.n, m);
    this.mesh.setColorAt(this.n, tmp.c.setRGB(r, g, b));
    this.n++;
  }
  flush() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.n = 0;
  }
  dispose() { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); this.mesh.removeFromParent(); }
}

const basic = (blend: Blend, map?: THREE.Texture, opacity = 1) => new THREE.MeshBasicMaterial({
  ...(map ? { map } : {}), transparent: true, opacity, depthWrite: false, toneMapped: false,
  blending: blend === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
});

const Y = new THREE.Vector3(0, 1, 0);

export class FX3D {
  private readonly root = new THREE.Group();
  private readonly glow: Pool;       // additive camera-facing glows: flames, sparks, ghosts
  private readonly bits: Pool;       // normal-blend billboards: blood, debris, bubbles
  private readonly bullets: Pool;
  private readonly balls: Pool;      // acid globs, grenades, bottles
  private readonly casings: Pool;
  private readonly shadows: Pool;
  private readonly decals: Pool;
  private readonly pools: Pool;      // acid pools, scorch marks
  private readonly rings: Pool;      // telegraph and boss rings
  private readonly dashed: Pool;     // search zone, molotov landing
  private readonly muzzles: Pool;
  private readonly items = new Map<string, Pool>();
  private readonly itemTex = new Map<string, THREE.Texture>();
  private readonly dashTex: THREE.Texture;

  constructor(parent: THREE.Object3D) {
    parent.add(this.root);
    const disc = softDisc(), quad = () => new THREE.PlaneGeometry(1, 1);
    this.shadows = new Pool(groundQuad(), basic('normal', disc, 0.5), 220, this.root, 1);
    this.decals = new Pool(groundQuad(), basic('normal', disc, 0.85), 260, this.root, 1);
    this.pools = new Pool(groundQuad(), basic('normal', disc, 0.7), 40, this.root, 1);
    this.rings = new Pool(ringGeometry(0.86, 1), basic('add'), 40, this.root, 2);
    this.dashTex = canvasTexture(64, 4, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 34, 4); });
    this.dashTex.wrapS = THREE.RepeatWrapping; this.dashTex.repeat.set(28, 1);
    this.dashed = new Pool(ringGeometry(0.93, 1, 96), basic('normal', this.dashTex, 0.8), 12, this.root, 2);
    this.casings = new Pool(new THREE.BoxGeometry(4, 1.6, 1.8).scale(U, U, U), new THREE.MeshBasicMaterial({ color: 0xffffff }), 100, this.root);
    this.bullets = new Pool(new THREE.BoxGeometry(1, 1, 1), basic('add'), 260, this.root, 3);
    this.balls = new Pool(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), 60, this.root);
    this.bits = new Pool(quad(), basic('normal', disc), 520, this.root, 3);
    this.glow = new Pool(quad(), basic('add', disc), 700, this.root, 4);
    const star = canvasTexture(64, 64, (c) => { drawMuzzle(c, 14, 32, 0, 14, 1); });
    this.muzzles = new Pool(groundQuad(), basic('add', star), 24, this.root, 5);
  }

  private billboard(p: Pool, cam: THREE.Camera, x: number, h: number, y: number, size: number, r: number, g: number, b: number) {
    tmp.v.set(x * U, h * U, y * U); tmp.s.setScalar(size * U);
    p.push(tmp.m.compose(tmp.v, cam.quaternion, tmp.s), r, g, b);
  }
  private flat(p: Pool, x: number, y: number, h: number, sx: number, sz: number, ang: number, r: number, g: number, b: number) {
    tmp.v.set(x * U, h, y * U); tmp.q.setFromAxisAngle(Y, -ang); tmp.s.set(sx * U, 1, sz * U);
    p.push(tmp.m.compose(tmp.v, tmp.q, tmp.s), r, g, b);
  }

  /** Icon textures for pickups come straight from the 2D art (drawItem), drawn once per look. */
  private itemPool(g: Game, it: Item) {
    const glow = it.type === 'piece' || it.type === 'goal';
    const key = `${it.type}:${it.w ?? ''}:${glow ? g.stage.id : ''}:${it.type === 'goal' ? g.boss.dead : ''}`;
    let p = this.items.get(key);
    if (!p) {
      const S = glow ? 128 : 48;
      const fake = { t: 0, stage: g.stage, boss: { dead: g.boss.dead } } as unknown as Game;
      const tex = canvasTexture(S * 2, S * 2, (c) => { c.scale(2, 2); drawItem(c, fake, { ...it, x: S / 2, y: S / 2 }, glow); });
      this.itemTex.set(key, tex);
      const m = basic('normal', tex); m.depthWrite = false;
      const geo = new THREE.PlaneGeometry(S, S).scale(U, U, U);
      p = new Pool(geo, m, 24, this.root, 3);
      this.items.set(key, p);
    }
    return p;
  }

  /** Store stills leave out the lamp heads (they crowd the hero at cover zoom). */
  lamps = true;

  update(g: Game, cam: THREE.Camera, attract: boolean) {
    const t = g.t, rm = reducedMotion;
    const p = g.p;

    // Contact shadows under everyone
    if (!attract) this.flat(this.shadows, p.x + 2, p.y + 3, 0.012, p.r * 2.4, p.r * 2.1, 0, 0, 0, 0);
    for (const e of g.enemies) if (!e.dead) this.flat(this.shadows, e.x + 2, e.y + 3, 0.012, e.r * 2.5, e.r * 2.2, 0, 0, 0, 0);

    // Ground: blood, pools, rings
    for (const d of g.decals) {
      const [r, gg, b] = rgba(d.c);
      this.flat(this.decals, d.x, d.y, 0.008, d.r * 2.2 * (d.stretch ?? 1), d.r * 1.8, d.ang ?? 0, r, gg, b);
    }
    for (const h of g.hazards) {
      const r = hazardRadius(h), fade = Math.min(1, h.life / 0.6);
      if (h.kind === 'acid') {
        this.flat(this.pools, h.x, h.y, 0.015, r * 2.4, r * 2.4, 0, 0.3 * fade, 0.55 * fade, 0.08 * fade);
        for (let k = 0; k < 7; k++) {
          const ph = rm ? 0.5 : (t * (0.8 + (k % 3) * 0.3) + k * 0.37 + h.seed) % 1, a = k * 2.4 + h.seed, d = r * (0.15 + ((k * 0.13 + h.seed * 0.01) % 0.7));
          this.billboard(this.glow, cam, h.x + Math.cos(a) * d, 2 + ph * 10, h.y + Math.sin(a) * d, (3 + ph * 5) * fade, 0.35 * (1 - ph), 0.5 * (1 - ph), 0.1 * (1 - ph));
        }
      } else {
        this.flat(this.pools, h.x, h.y, 0.015, r * 2.1, r * 2.1, 0, 0.02, 0.012, 0.008);
        for (let k = 0; k < 16; k++) {
          const ph = t * (5 + (k % 4)) + h.seed + k * 1.9, s = rm ? 0.6 : (Math.sin(ph) + 1) / 2;
          const a = k * 2.39 + h.seed, d = r * 0.8 * Math.sqrt((k * 0.618) % 1), hot = k % 3 === 0;
          this.billboard(this.glow, cam, h.x + Math.cos(a) * d, 4 + s * 12, h.y + Math.sin(a) * d, (9 + s * 9) * fade, hot ? 0.9 : 0.8, hot ? 0.65 : 0.3, hot ? 0.3 : 0.05);
        }
      }
    }
    for (const L of g.level.layers?.lights ?? []) {
      if (L.kind === 'lamp') {
        if (!this.lamps) continue;
        // The lamp head itself, glowing (stutters when broken)
        const k = lightLevel(L, t), [r, gg, b] = rgba(`rgb(${L.rgb})`);
        this.billboard(this.glow, cam, L.x, 57, L.y, 34, r * 0.55 * k, gg * 0.55 * k, b * 0.55 * k);
        this.billboard(this.glow, cam, L.x, 57, L.y, 10, k, k, k * 0.9);
        continue;
      }
      for (let k = 0; k < 8; k++) {
        const ph = t * (4 + k * 0.7) + L.seed + k * 1.7, s = rm ? 0.6 : (Math.sin(ph) + 1) / 2;
        this.billboard(this.glow, cam, L.x + Math.sin(L.seed + k * 2.1) * 9, 8 + s * 14 + (k % 3) * 4, L.y + Math.cos(L.seed + k * 1.3) * 5, 10 + s * 10, 0.85, 0.35 + (k % 3 === 0 ? 0.3 : 0), 0.08);
      }
    }
    const pulse = (k: number) => 0.5 + 0.5 * Math.sin(k * 30);
    for (const e of g.enemies) {
      if (e.dead) continue;
      if (e.windup > 0) {
        const green = e.kind === 'patient0', a = rm ? 0.8 : pulse(e.windup);
        this.flat(this.rings, e.x, e.y, 0.03, (e.r + 9) * 2, (e.r + 9) * 2, 0, (green ? 0.6 : 1) * a, (green ? 0.95 : 0.3) * a, (green ? 0.3 : 0.2) * a);
      }
      if (e.kind === 'kane' || e.kind === 'vex') this.flat(this.rings, e.x, e.y, 0.03, (e.r + 6) * 2, (e.r + 6) * 2, 0, 1, e.kind === 'vex' ? 0.45 : 0.7, e.kind === 'vex' ? 0.25 : 0.28);
    }
    if (g.zone) {
      const z = g.zone, r = z.r + (rm ? 0 : Math.sin(t * 2.5) * 4);
      this.flat(this.dashed, z.x, z.y, 0.03, r * 2, r * 2, rm ? 0 : t * 0.15, 1, 0.71, 0.28);
    }

    // Pickups: bob and glow; objectives stand taller
    for (const it of g.items) {
      if (it.gone) continue;
      const big = it.type === 'piece' || it.type === 'goal', bob = rm ? 0 : Math.sin(t * 3 + it.x) * 2;
      tmp.v.set(it.x * U, (big ? 30 : 12 + bob) * U, it.y * U);
      tmp.s.setScalar(1);
      this.itemPool(g, it).push(tmp.m.compose(tmp.v, cam.quaternion, tmp.s), 1, 1, 1);
    }

    // Brass on the ground
    for (const k of g.casings) {
      tmp.v.set(k.x * U, 0.03, k.y * U); tmp.q.setFromAxisAngle(Y, -k.rot); tmp.s.setScalar(1);
      const a = Math.min(1, k.life / 0.6);
      this.casings.push(tmp.m.compose(tmp.v, tmp.q, tmp.s), 0.85 * a, 0.62 * a, 0.2 * a);
    }

    // Shots in flight
    for (const b of g.bullets) {
      if (b.lob) {
        const L = b.lob, k = Math.min(1, 1 - b.life / L.T), hgt = Math.sin(Math.PI * k) * 46 + 6;
        tmp.v.set(b.x * U, hgt * U, b.y * U); tmp.q.identity(); tmp.s.setScalar((b.grenade ? 4.5 : 4) * U);
        if (b.grenade) this.balls.push(tmp.m.compose(tmp.v, tmp.q, tmp.s), 0.08, 0.12, 0.05);
        else { this.balls.push(tmp.m.compose(tmp.v, tmp.q, tmp.s), 0.1, 0.25, 0.12); this.billboard(this.glow, cam, b.x, hgt + 6, b.y, 10, 1, 0.55, 0.15); }
        const rr = b.grenade ? 18 + (1 - k) * 12 : 58 * (1.15 - k * 0.3);
        this.flat(this.dashed, L.tx, L.ty, 0.035, rr * 2, rr * 2, rm ? 0 : t, 1, b.grenade ? 0.8 : 0.45, b.grenade ? 0.45 : 0.25);
        continue;
      }
      if (b.flame) {
        const k = 1 - b.life / WEAPONS.flamer.life;
        this.billboard(this.glow, cam, b.x, 16 + k * 8, b.y, 12 + k * 22, 1 * (1 - k * 0.5), (0.75 - k * 0.45) * (1 - k * 0.5), 0.2 * (1 - k));
        continue;
      }
      if (b.acid) {
        tmp.v.set(b.x * U, 18 * U, b.y * U); tmp.q.identity(); tmp.s.setScalar(4.5 * U);
        this.balls.push(tmp.m.compose(tmp.v, tmp.q, tmp.s), 0.55, 0.85, 0.2);
        this.billboard(this.glow, cam, b.x, 18, b.y, 20, 0.25, 0.4, 0.05);
        continue;
      }
      const mine = b.from === 'player', w = mine ? 2.4 * Math.sqrt(b.dmg / 24) : 2.6, sp = Math.hypot(b.vx, b.vy) || 1, len = sp * 0.035;
      tmp.v.set((b.x - (b.vx / sp) * len * 0.5) * U, 22 * U, (b.y - (b.vy / sp) * len * 0.5) * U);
      tmp.q.setFromAxisAngle(Y, -Math.atan2(b.vy, b.vx)); tmp.s.set(len * U, w * U, w * U);
      this.bullets.push(tmp.m.compose(tmp.v, tmp.q, tmp.s), mine ? 1 : 1, mine ? 0.85 : 0.35, mine ? 0.45 : 0.22);
    }

    // Sparks, blood, smoke
    for (const f of g.fx) {
      const k = Math.max(0, f.life / f.max), [r, gg, b] = rgba(f.c), bright = r + gg + b > 1.4;
      if (bright) this.billboard(this.glow, cam, f.x, 4 + k * 16, f.y, f.s * 3.2 * (0.4 + k * 0.6), r, gg, b);
      else this.billboard(this.bits, cam, f.x, 4 + k * 16, f.y, f.s * 2.4 * (0.4 + k * 0.6), r, gg, b);
    }
    for (const gh of g.ghosts) {
      const a = Math.max(0, gh.life / 0.22) * 0.45;
      this.billboard(this.glow, cam, gh.x, 22, gh.y, p.r * 4, a, a * 0.75, a * 0.4);
    }
    for (const fl of g.flashes) {
      const a = (fl.life / fl.max) * 0.3, [r, gg, b] = rgba(`rgb(${fl.rgb})`);
      this.billboard(this.glow, cam, fl.x, 20, fl.y, Math.min(fl.r * 0.7, 120), r * a, gg * a, b * a);
    }

    // Muzzle flashes: flat stars at gun height pointing along the shot
    if (p.flash > 0 && !attract) {
      const w = p.special && p.useSpecial ? p.special.id : 'pistol', k = Math.min(1, (p.flash / 0.06) * 1.4);
      const tip = (w === 'pistol' ? 15 + p.power * 2.5 : { shotgun: 26, smg: 18, flamer: 22, launcher: 24 }[w]) + 12, size = ((w === 'shotgun' ? 12 : 7) + p.power) * 4.6;
      this.flat(this.muzzles, p.x + Math.cos(p.ang) * (tip + size * 0.28), p.y + Math.sin(p.ang) * (tip + size * 0.28), 26 * U, size, size, p.ang, k, k, k);
    }
    for (const e of g.enemies) {
      if (e.flash <= 0 || e.dead || !isHuman(e.kind)) continue;
      const k = Math.min(1, (e.flash / 0.06) * 1.4), tip = e.r + 22;
      this.flat(this.muzzles, e.x + Math.cos(e.ang) * tip, e.y + Math.sin(e.ang) * tip, (e.r * 2.4) * U, 30, 30, e.ang, k, k * 0.8, k * 0.6);
    }

    for (const pl of [this.shadows, this.decals, this.pools, this.rings, this.dashed, this.casings, this.bullets, this.balls, this.bits, this.glow, this.muzzles, ...this.items.values()]) pl.flush();
  }

  dispose() {
    for (const pl of [this.shadows, this.decals, this.pools, this.rings, this.dashed, this.casings, this.bullets, this.balls, this.bits, this.glow, this.muzzles, ...this.items.values()]) pl.dispose();
    for (const t of this.itemTex.values()) t.dispose();
    this.dashTex.dispose();
    this.root.removeFromParent();
  }
}
