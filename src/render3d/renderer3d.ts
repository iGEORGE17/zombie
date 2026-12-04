import * as THREE from 'three';
import { T, isBoss, isHuman } from '../config';
import { reducedMotion } from '../core/env';
import { type Projection, worldToScreen } from '../game/camera';
import { hazardRadius } from '../game/hazards';
import type { Enemy, Game } from '../game/types';
import { lightLevel } from '../render/lighting';
import { drawMinimap } from '../render/minimap';
import { drawScreenFx, drawZoneArrow } from '../render/overlay';
import { type View, updateCamera } from '../render/renderer';
import { drawRain } from '../render/weather';
import type { Level } from '../world/level';
import { type City3D, buildCity } from './city3d';
import { FX3D } from './fx3d';
import { type RigId, heightOf, rigFor } from './models';
import { type ActorState, InstancedRig, rigMaterial, rootMatrix } from './rig';
import { BEHIND, CLOSE, FOV, aimCamera, behindCamera, frame3d, projection } from './projection';
import { occludee, seeUniforms, silhouette } from './see';
import { U, rgba, tmp } from './util';

/**
 * The game in 3D: same simulation, drawn with three.js from a tilted top-down camera. Text, the
 * reticle, screen effects and the minimap stay on the 2D canvas laid over it (positions projected
 * through the camera), so they read exactly as before.
 */

export type Quality = 'high' | 'low';


interface PoolLight { light: THREE.PointLight }
interface LightReq { x: number; y: number; h: number; rgb: [number, number, number]; i: number; d: number; score: number }

export class Renderer3D {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 200);
  private readonly hemi = new THREE.HemisphereLight(0x5a6890, 0x14161c, 1);
  private readonly moon = new THREE.DirectionalLight(0x8ea4d0, 0.5);
  private readonly torch = new THREE.SpotLight(0xffe4b8, 30, 15, 0.6, 0.55, 1);
  private readonly halo = new THREE.PointLight(0xffd9a0, 6, 6.5, 1.2);
  private readonly pool: PoolLight[] = [];
  private readonly actors = new THREE.Group();
  private readonly rigs = new Map<RigId, InstancedRig>();
  private readonly rigMat = occludee(rigMaterial(true));
  private readonly ghostMats = { player: silhouette(0xffb547, 0.6), crew: silhouette(0xff7a66, 0.4), infected: silhouette(0xc4d6a0, 0.32) };
  /** Seconds of slow frames, for dropping to the low tier; `auto` off pins the tier. */
  private slow = 0;
  auto = true;
  /** Store art: no silhouettes through buildings and no cut-outs (nothing needs finding in a still). */
  still = false;
  private readonly fx: FX3D;
  private city: City3D | null = null;
  private level: Level | null = null;
  private proj: { w: number; h: number; p: Projection } | null = null;
  private player = { x: 0, y: 0 };
  /** Camera to its focus point, in tiles (the depth fade starts past it). */
  private camDist = 20;
  /** This frame uses the behind-the-shoulder rig. */
  private behind = false;
  private readonly root = new THREE.Matrix4();
  private readonly state: ActorState = { x: 0, y: 0, ang: 0, r: 0, step: 0, wob: 0, t: 0, hit: 0, windup: 0, phase: 0, dead: false, life: 0, tint: 0 };
  private w = 1; h = 1; private dpr = 1;
  lost = false;

  constructor(readonly canvas: HTMLCanvasElement, public quality: Quality, onLost: () => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === 'high', powerPreference: 'high-performance', alpha: false, stencil: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x07080b);
    this.renderer.shadowMap.enabled = quality === 'high';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; onLost(); });

    this.scene.add(this.hemi, this.moon, this.moon.target, this.torch, this.torch.target, this.halo, this.actors);
    this.moon.position.set(-0.4, 1, -0.6);
    if (quality === 'high') {
      this.torch.castShadow = true;
      this.torch.shadow.mapSize.set(1024, 1024);
      this.torch.shadow.camera.near = 0.3;
      this.torch.shadow.bias = -0.002;
    }
    for (let k = 0; k < (quality === 'high' ? 6 : 3); k++) {
      const light = new THREE.PointLight(0xffffff, 0, 5, 1.3);
      this.scene.add(light);
      this.pool.push({ light });
    }
    this.fx = new FX3D(this.scene);
  }

  resize(view: View) {
    this.dpr = Math.min(view.dpr, this.quality === 'high' ? 2 : 1.25);
    if (view.w === this.w && view.h === this.h && this.renderer.getPixelRatio() === this.dpr) return;
    this.w = view.w; this.h = view.h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(view.w, view.h, false);
    this.camera.aspect = view.w / view.h;
    this.camera.updateProjectionMatrix();
  }

  private setLevel(level: Level) {
    if (this.level === level) return;
    this.city?.dispose();
    this.city = level.layers ? buildCity(level, this.quality === 'high') : null;
    if (this.city) this.scene.add(this.city.group);
    this.level = level;
  }

  private rig(id: RigId) {
    let r = this.rigs.get(id);
    if (!r) {
      const cap = id === 'player' ? 1 : isBoss(id) ? 8 : isHuman(id) ? 80 : 260;
      const ghost = id === 'player' ? this.ghostMats.player : isHuman(id) ? this.ghostMats.crew : this.ghostMats.infected;
      r = new InstancedRig(rigFor(id), cap, this.rigMat, this.actors, this.quality === 'high', ghost);
      this.rigs.set(id, r);
    }
    return r;
  }

  /** Point the camera like the 2D view: same follow, lead and clamping, then tilt it back. */
  private placeCamera(g: Game, view: View) {
    const Z = view.z, { ww, wh } = frame3d(view.w / Z, view.h / Z);
    g.cam.z = Z;
    updateCamera(g, view, ww, wh); // follow and clamp to the map using the closer view's size
    const motion = !reducedMotion && !view.attract;
    const sx = (motion ? (Math.random() - 0.5) * g.shake : 0) + (motion ? g.cam.kx : 0);
    const sy = (motion ? (Math.random() - 0.5) * g.shake : 0) + (motion ? g.cam.ky : 0);
    this.behind = g.cam.yaw !== undefined && !view.attract && !view.focus;
    const fov = this.behind ? BEHIND.fov : FOV;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (this.behind) {
      this.camDist = behindCamera(this.camera, g.p.x * U, g.p.y * U, g.cam.yaw!, { x: sx * U * 0.5, y: sy * U * 0.5 });
    } else {
      const fx = (g.cam.x + ww / 2 + sx) * U, fz = (g.cam.y + wh / 2 + sy) * U;
      this.camDist = aimCamera(this.camera, fx, fz, ww * U, (wh / 2) * U);
    }
    if (!this.proj || this.proj.w !== this.w || this.proj.h !== this.h) {
      this.proj = { w: this.w, h: this.h, p: projection(this.camera, this.w, this.h, () => ({ x: this.player.x, y: this.player.y })) };
    }
    this.player = g.p;
    g.cam.proj = this.proj.p;
  }

  private lights(g: Game, attract: boolean, darkness?: number) {
    const p = g.p, inf = Math.min(1, p.inf / 100), fog = g.stage.theme.fog ?? 0;
    // Night: blue-black, sickening to green as the infection climbs; brighter behind the menu.
    // `darkness` (0..1, store art) maps onto the night's ambient level, matching the 2D scale (0.74 in play)
    const base = darkness !== undefined ? 1.45 + (0.74 - darkness) * 2 : attract ? 2.1 : 1.45;
    this.hemi.intensity = base * (1 - fog * 0.1);
    this.hemi.color.setRGB(0.22 + inf * 0.02, 0.26 + inf * 0.2, 0.42 - inf * 0.15, THREE.SRGBColorSpace);
    this.moon.intensity = attract ? 0.9 : 0.6;
    this.moon.target.position.set(this.camera.position.x, 0, this.camera.position.z - 6);
    // From high on the camera's side, so the faces you see catch a little moonlight
    this.moon.position.set(this.moon.target.position.x - 5, 12, this.moon.target.position.z + 7);
    // Depth fade: the low camera sees far up the map; past the survivor's distance the city sinks into
    // the night (or the stage's haze), so the far edge and horde spawns 13+ tiles out stay hidden.
    const hazy = fog > 0;
    const fc = hazy ? new THREE.Color().setRGB(0.27, 0.26, 0.32, THREE.SRGBColorSpace) : new THREE.Color(0x07080b);
    if (!(this.scene.fog instanceof THREE.Fog)) this.scene.fog = new THREE.Fog(fc, 1, 2);
    const fade = attract ? 2 : 1; // the menu backdrop shows more of the city
    let near = this.camDist + (hazy ? 3 - fog * 2 : 6) * fade, far = this.camDist + (hazy ? 12 - fog * 3 : 15) * fade;
    // Behind the shoulder you look down the street: fade from 8 tiles out, gone by the spawn ring
    if (this.behind) { near = this.camDist + (hazy ? 5 - fog * 2 : 8); far = this.camDist + (hazy ? 13 - fog * 3 : 17); }
    this.scene.fog.color.copy(fc); this.scene.fog.near = near; this.scene.fog.far = far;
    this.renderer.setClearColor(hazy ? 0x15141a : 0x07080b);


    // Flashlight from chest height along the aim, and a warm halo round the survivor
    this.torch.visible = this.halo.visible = !attract;
    const reach = 1 - fog * 0.35;
    this.torch.position.set(p.x * U, 1.15, p.y * U);
    this.torch.target.position.set((p.x + Math.cos(p.ang) * 200) * U, 0, (p.y + Math.sin(p.ang) * 200) * U);
    this.torch.distance = (480 * reach) * U;
    this.torch.intensity = 26;
    this.halo.position.set(p.x * U, 1.6, p.y * U);
    this.halo.distance = 210 * (1 - fog * 0.3) * U;

    // Short-lived and flickering lights compete for a small fixed pool, nearest and brightest first
    const fx = this.camera.position.x * T, fz = (this.camera.position.z - 6) * T;
    const reqs: LightReq[] = [];
    const add = (x: number, y: number, h: number, rgb: string, i: number, d: number) => {
      if (i <= 0.02) return;
      const dist = Math.hypot(x - fx, y - fz) / T;
      if (dist > 22) return;
      const [r, gg, b] = rgba(`rgb(${rgb})`);
      reqs.push({ x, y, h, rgb: [r, gg, b], i, d, score: i / (1 + dist * 0.15) });
    };
    if (p.flash > 0 && !attract) add(p.x + Math.cos(p.ang) * 24, p.y + Math.sin(p.ang) * 24, 28, '255,200,120', 7 * Math.min(1, p.flash / 0.06), 7);
    for (const f of g.flashes) add(f.x, f.y, 26, f.rgb, 9 * (f.life / f.max), (f.r / T) * 1.4);
    for (const h of g.hazards) if (h.kind === 'fire') add(h.x, h.y, 22, '255,120,40', 6 * Math.min(1, h.life / 0.6) * (0.9 + Math.sin(g.t * 13 + h.seed) * 0.1), (hazardRadius(h) / T) * 3);
    for (const e of g.enemies) if (e.flash > 0 && !e.dead) add(e.x, e.y, 30, '255,170,110', 4, 5);
    for (const L of g.level.layers?.lights ?? []) if (L.kind === 'fire') add(L.x, L.y, 26, L.rgb, 4.5 * lightLevel(L, g.t), (L.r / T) * 1.2);
    for (const it of g.items) if (!it.gone && (it.type === 'piece' || it.type === 'goal')) add(it.x, it.y, 34, it.type === 'piece' ? '255,181,71' : g.stage.theme.goalRgb, 3.2, 4);
    reqs.sort((a, b) => b.score - a.score);
    this.pool.forEach(({ light }, k) => {
      const r = reqs[k];
      if (!r) { light.intensity = 0; return; }
      light.position.set(r.x * U, r.h * U, r.y * U);
      light.color.setRGB(...r.rgb);
      light.intensity = r.i;
      light.distance = r.d;
    });
  }

  private actorState(e: Enemy, t: number): ActorState {
    const s = this.state;
    s.x = e.x; s.y = e.y; s.ang = e.ang; s.r = e.r; s.step = e.step; s.wob = e.wob; s.t = t;
    s.hit = e.hit > 0 ? 1 : 0; s.windup = e.windup; s.phase = e.phase; s.dead = false; s.life = 0; s.tint = e.tint;
    s.weapon = undefined; s.power = undefined; s.swing = undefined;
    return s;
  }

  private drawActors(g: Game, attract: boolean) {
    for (const r of this.rigs.values()) r.begin();
    for (const e of g.enemies) {
      if (e.dead) continue;
      const s = this.actorState(e, g.t);
      const crouch = e.kind === 'runner' && e.windup > 0;
      const sq = crouch ? { y: 0.72, xz: 1.12 } : s.hit && !reducedMotion ? { y: 0.9, xz: 1.08 } : { y: 1, xz: 1 };
      this.rig(e.kind).add(s, rootMatrix(this.root, s, sq));
    }
    for (const c of g.corpses) {
      const s = this.state, H = heightOf(c.kind);
      s.x = c.x - Math.cos(c.ang) * H * 0.45; s.y = c.y - Math.sin(c.ang) * H * 0.45;
      s.ang = c.ang; s.r = c.r; s.step = 0; s.wob = 0; s.t = g.t; s.hit = 0; s.windup = 0; s.phase = 0; s.dead = true; s.life = c.life; s.tint = c.tint;
      const sink = c.life < 1.5 ? (1 - c.life / 1.5) * c.r * 0.9 : 0;
      this.rig(c.kind).add(s, rootMatrix(this.root, s, { y: 1, xz: 1 }, c.r * 0.42 - sink));
    }
    if (!attract) {
      const p = g.p, s = this.state;
      s.x = p.x; s.y = p.y; s.ang = p.ang; s.r = p.r; s.step = p.step; s.wob = 0; s.t = g.t; s.hit = 0; s.windup = 0; s.phase = 0; s.dead = false; s.life = 0; s.tint = 0;
      s.weapon = p.special && p.useSpecial ? p.special.id : 'pistol'; s.power = p.power; s.swing = p.swing;
      this.rig('player').add(s, rootMatrix(this.root, s, { y: 1, xz: 1 }));
    }
    for (const r of this.rigs.values()) r.end();
  }

  /** Cut-outs in buildings round the survivor and their target, sized to the zoom. */
  private seeThrough(g: Game, attract: boolean) {
    const bw = this.w * this.dpr, bh = this.h * this.dpr;
    const set = (u: THREE.Vector4, x: number, y: number, hpx: number, rad: number) => {
      tmp.v.set(x * U, hpx * U, y * U);
      const depth = tmp.v2.copy(tmp.v).applyMatrix4(this.camera.matrixWorldInverse).z;
      tmp.v.project(this.camera);
      u.set(((tmp.v.x + 1) / 2) * bw, ((tmp.v.y + 1) / 2) * bh, rad * this.dpr, -depth);
    };
    const z = g.cam.z;
    // Low camera: trees and walls well in front of the survivor loom over the bottom of the screen; thin them out
    if (attract || this.still) seeUniforms.uNear.value.set(0, 0);
    // Behind the shoulder: anything between the lens and the survivor thins out
    else if (this.behind) seeUniforms.uNear.value.set(this.camDist - 0.9, this.camDist - 2.6);
    else seeUniforms.uNear.value.set(this.camDist - 3.5, this.camDist - 7);
    if (attract || this.still) seeUniforms.uSeeA.value.set(0, 0, 0, 0);
    else if (this.behind) {
      // The survivor fills much of the frame here: size the cut-out from how tall they stand on screen
      const head = worldToScreen(g.cam, g.p.x, g.p.y, 46), foot = worldToScreen(g.cam, g.p.x, g.p.y, 0);
      set(seeUniforms.uSeeA.value, g.p.x, g.p.y, 22, Math.max(50, Math.abs(foot.y - head.y) * 0.85));
    } else set(seeUniforms.uSeeA.value, g.p.x, g.p.y, 22, 120 * z * CLOSE);
    const t = g.p.target;
    if (t && !t.dead && !attract && !this.still) {
      const head = worldToScreen(g.cam, t.x, t.y, heightOf(t.kind)), foot = worldToScreen(g.cam, t.x, t.y, 0);
      set(seeUniforms.uSeeB.value, t.x, t.y, 22, Math.max((t.r + 34) * z * 1.8 * CLOSE * (this.behind ? 0 : 1), Math.abs(foot.y - head.y) * 0.9));
    }
    else seeUniforms.uSeeB.value.set(0, 0, 0, 0);
  }

  /** Slow machine: drop shadows, half the pool lights and the pixel ratio. Shaders rebuild once. */
  degrade() {
    if (this.quality === 'low') return;
    this.quality = 'low';
    this.renderer.shadowMap.enabled = false;
    this.torch.castShadow = false;
    for (const r of this.rigs.values()) r.setShadows(false);
    this.scene.traverse((o) => { o.castShadow = false; o.receiveShadow = false; });
    for (const { light } of this.pool.splice(3)) light.removeFromParent();
    this.w = -1; // re-apply the pixel ratio on the next resize
    console.info('[3D] slow frames: switched to the low tier');
  }

  render(g: Game, view: View, ctx: CanvasRenderingContext2D, mctx: CanvasRenderingContext2D) {
    if (this.lost) return;
    // Sustained frames slower than ~40 fps while playing: step down a tier
    if (this.auto && view.dt !== undefined && !view.attract && document.visibilityState === 'visible') {
      this.slow = view.dt > 0.025 ? this.slow + view.dt : Math.max(0, this.slow - view.dt * 0.5);
      if (this.slow > 2.5) this.degrade();
    }
    this.resize(view);
    this.setLevel(g.level);
    const attract = !!view.attract;
    this.placeCamera(g, view);
    this.lights(g, attract, view.darkness);
    this.drawActors(g, attract);
    for (const m of Object.values(this.ghostMats)) m.visible = !this.still;
    this.fx.lamps = !this.still;
    const lamps = this.city?.group.getObjectByName('lamps');
    if (lamps) lamps.visible = !this.still;
    this.fx.update(g, this.camera, attract);
    this.seeThrough(g, attract);
    this.renderer.render(this.scene, this.camera);
    this.overlay(g, view, ctx, mctx, attract);
  }

  /** The flat layer on top: popups, reticle, rain, damage/infection edges, zone arrow, minimap. */
  private overlay(g: Game, view: View, ctx: CanvasRenderingContext2D, mctx: CanvasRenderingContext2D, attract: boolean) {
    const { dpr, w, h } = view, p = g.p, cam = g.cam;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (g.popups.length) {
      ctx.textAlign = 'center';
      for (const u of g.popups) {
        const k = u.life / u.max, pop = u.big && !reducedMotion ? 1 + Math.max(0, k - 0.8) * 2.5 : 1;
        const s = worldToScreen(cam, u.x, u.y, 40);
        ctx.font = u.big ? `${Math.round(22 * pop * Math.max(0.8, cam.z))}px "Saira Stencil One",Impact,sans-serif` : '600 13px "IBM Plex Mono",monospace';
        ctx.globalAlpha = Math.min(1, k * 2.5);
        ctx.fillStyle = 'rgba(5,6,9,.85)'; ctx.fillText(u.text, s.x + 1.5, s.y + 1.5);
        ctx.fillStyle = u.c; ctx.fillText(u.text, s.x, s.y);
      }
      ctx.globalAlpha = 1;
    }
    // Behind the shoulder with a mouse: a crosshair where the gun points, 8 tiles out at chest height
    if (this.behind && !attract && !document.body.classList.contains('touch')) {
      const a = worldToScreen(cam, p.x + Math.cos(p.ang) * 8 * T, p.y + Math.sin(p.ang) * 8 * T, 24);
      crosshair(ctx, a.x, a.y, !!(p.target && !p.target.dead));
    }
    const t = p.target;
    if (t && !t.dead && !attract) {
      const top = worldToScreen(cam, t.x, t.y, heightOf(t.kind) * 1.02), foot = worldToScreen(cam, t.x, t.y, 0);
      const cx = (top.x + foot.x) / 2, cy = (top.y + foot.y) / 2, r = Math.max((t.r + 7) * cam.z, Math.abs(foot.y - top.y) * 0.6);
      reticle(ctx, cx, cy, r, g.t);
    }
    if (g.stage.theme.rain) drawRain(ctx, g, view);
    if (!attract) {
      drawScreenFx(ctx, g, view);
      const ps = worldToScreen(cam, p.x, p.y);
      drawZoneArrow(ctx, g, view, ps.x, ps.y);
      drawMinimap(mctx, g);
    }
  }

  dispose() {
    this.city?.dispose();
    this.fx.dispose();
    for (const r of this.rigs.values()) r.dispose();
    this.rigMat.dispose();
    for (const m of Object.values(this.ghostMats)) m.dispose();
    this.renderer.dispose();
  }
}

function reticle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number) {
  const s = r + (reducedMotion ? 0 : Math.sin(t * 8) * 1.5), k = Math.max(5, s * 0.45);
  ctx.strokeStyle = 'rgba(255,181,71,.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    ctx.moveTo(x + sx * s, y + sy * (s - k));
    ctx.lineTo(x + sx * s, y + sy * s);
    ctx.lineTo(x + sx * (s - k), y + sy * s);
  }
  ctx.stroke();
}

function crosshair(ctx: CanvasRenderingContext2D, x: number, y: number, locked: boolean) {
  ctx.strokeStyle = locked ? 'rgba(255,181,71,.95)' : 'rgba(240,236,226,.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * 5, y + dy * 5); ctx.lineTo(x + dx * 12, y + dy * 12); }
  ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(x - 1, y - 1, 2, 2);
}

/** Can this browser run the 3D renderer? */
export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!c.getContext('webgl2');
  } catch { return false; }
}

