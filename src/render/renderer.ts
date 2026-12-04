import { MH, MW, T, WEAPONS } from '../config';
import { clamp } from '../core/math';
import { reducedMotion } from '../core/env';
import type { Game } from '../game/types';
import { drawCasing, drawCorpse, drawDecal, drawEnemy, drawGhost, drawItem, drawMuzzle, drawPlayer, gunLength } from './draw';
import { drawHazardGlow, drawHazardGround, drawLob } from './hazards';
import { drawGlow, drawLighting } from './lighting';
import { drawMinimap } from './minimap';
import { drawScreenFx, drawZoneArrow } from './overlay';
import { drawFog, drawRain } from './weather';

export interface View {
  w: number; h: number; dpr: number; z: number;
  /** Camera centre override (cover art, attract mode); defaults to the player plus aim lead. */
  focus?: { x: number; y: number };
  /** Real seconds since the last frame, for camera smoothing. Omit to snap. */
  dt?: number;
  /** Menu backdrop: no player, no flashlight, slightly brighter night. */
  attract?: boolean;
  /** Override the night's darkness (0..1), e.g. for store art. */
  darkness?: number;
}

/** Size the canvas to the window. Zoom keeps ~15 tiles across the short side. */
export function measureView(canvas: HTMLCanvasElement): View {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  return { w, h, dpr, z: clamp(Math.min(w, h) / (15 * T), 0.66, 1.5) };
}

/** How far (world px) the camera leads toward where you aim. */
const LEAD = 70;

export function updateCamera(g: Game, view: View, ww: number, wh: number) {
  const cam = g.cam, p = g.p;
  const f = view.focus ?? { x: p.x + Math.cos(p.ang) * LEAD, y: p.y + Math.sin(p.ang) * LEAD };
  const tx = clamp(f.x - ww / 2, 0, MW * T - ww), ty = clamp(f.y - wh / 2, 0, MH * T - wh);
  if (!cam.ready || view.dt === undefined || view.focus) {
    cam.x = tx; cam.y = ty; cam.ready = !view.focus;
  } else {
    const k = 1 - Math.exp(-view.dt * 7);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
  }
}

export function render(ctx: CanvasRenderingContext2D, mctx: CanvasRenderingContext2D, g: Game, view: View) {
  const { w: vw, h: vh, dpr, z: Z } = view, p = g.p, ww = vw / Z, wh = vh / Z;
  const cam = g.cam;
  cam.z = Z;
  updateCamera(g, view, ww, wh);
  const motion = !reducedMotion && !view.attract;
  const sx = (motion ? (Math.random() - 0.5) * g.shake : 0) + (motion ? cam.kx : 0);
  const sy = (motion ? (Math.random() - 0.5) * g.shake : 0) + (motion ? cam.ky : 0);
  const toScreen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const toWorld = () => ctx.setTransform(dpr * Z, 0, 0, dpr * Z, (-cam.x + sx) * dpr * Z, (-cam.y + sy) * dpr * Z);
  const x0 = cam.x - 80, y0 = cam.y - 80, x1 = cam.x + ww + 80, y1 = cam.y + wh + 80;
  const inView = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;

  toScreen();
  ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, vw, vh);

  // Ground: baked city, splats, brass, bodies
  toWorld();
  if (g.level.layers) {
    const bx = Math.max(0, Math.floor(cam.x - 20)), by = Math.max(0, Math.floor(cam.y - 20));
    const w = Math.min(MW * T - bx, Math.ceil(ww) + 42), h = Math.min(MH * T - by, Math.ceil(wh) + 42);
    ctx.drawImage(g.level.layers.ground, bx, by, w, h, bx, by, w, h);
  }
  for (const d of g.decals) if (inView(d.x, d.y)) drawDecal(ctx, d);
  for (const h of g.hazards) if (inView(h.x, h.y)) drawHazardGround(ctx, h, g.t);
  for (const k of g.casings) if (inView(k.x, k.y)) drawCasing(ctx, k);
  for (const c of g.corpses) if (inView(c.x, c.y)) drawCorpse(ctx, c);
  if (g.zone) {
    const z = g.zone, pulse = reducedMotion ? 0 : Math.sin(g.t * 2.5) * 4;
    ctx.setLineDash([10, 10]); ctx.strokeStyle = 'rgba(255,181,71,.5)'; ctx.lineWidth = 2.5;
    ctx.lineDashOffset = reducedMotion ? 0 : -g.t * 12;
    ctx.beginPath(); ctx.arc(z.x, z.y, z.r + pulse, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,181,71,.05)'; ctx.beginPath(); ctx.arc(z.x, z.y, z.r + pulse, 0, 7); ctx.fill();
  }
  for (const it of g.items) if (inView(it.x, it.y) && it.type !== 'piece' && it.type !== 'goal') drawItem(ctx, g, it, false);
  for (const e of g.enemies) if (inView(e.x, e.y)) drawEnemy(ctx, e, g.t);
  for (const gh of g.ghosts) drawGhost(ctx, gh, p.r);
  if (!view.attract) drawPlayer(ctx, p);

  // Darkness with light holes, then coloured glow
  drawLighting(ctx, g, view, { shakeX: sx, shakeY: sy, attract: !!view.attract, darkness: view.darkness });
  toWorld();
  const fog = g.stage.theme.fog ?? 0;
  if (fog > 0) drawFog(ctx, g, view, fog);
  drawGlow(ctx, g, view);
  for (const h of g.hazards) if (inView(h.x, h.y)) drawHazardGlow(ctx, h, g.t);

  // Things that shine through the dark
  for (const it of g.items) if ((it.type === 'piece' || it.type === 'goal') && inView(it.x, it.y)) drawItem(ctx, g, it, true);
  ctx.lineCap = 'round';
  for (const b of g.bullets) {
    if (b.lob) { drawLob(ctx, b, g.t); continue; }
    if (b.flame) {
      const k = 1 - b.life / WEAPONS.flamer.life;
      ctx.save(); ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255,${Math.round(190 - k * 110)},60,${0.5 * (1 - k * 0.6)})`;
      ctx.beginPath(); ctx.arc(b.x, b.y, 5 + k * 9, 0, 7); ctx.fill();
      ctx.restore();
      continue;
    }
    if (!inView(b.x, b.y)) continue;
    if (b.acid) {
      ctx.fillStyle = 'rgba(166,216,74,.35)'; ctx.beginPath(); ctx.arc(b.x, b.y, 9, 0, 7); ctx.fill();
      ctx.fillStyle = '#c3ec62'; ctx.beginPath(); ctx.arc(b.x, b.y, 4.5, 0, 7); ctx.fill();
      continue;
    }
    const mine = b.from === 'player', wdt = mine ? 2.4 * Math.sqrt(b.dmg / 24) : 2.6;
    const tx = b.x - b.vx * 0.028, ty = b.y - b.vy * 0.028;
    ctx.strokeStyle = mine ? 'rgba(255,190,90,.22)' : 'rgba(255,90,60,.28)'; ctx.lineWidth = wdt * 2.2;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(tx, ty); ctx.stroke();
    ctx.strokeStyle = mine ? '#ffe6a8' : '#ff8a66'; ctx.lineWidth = wdt * 0.8;
    ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(tx, ty); ctx.stroke();
  }
  for (const f of g.fx) {
    if (!inView(f.x, f.y)) continue;
    ctx.globalAlpha = Math.max(0, f.life / f.max); ctx.fillStyle = f.c;
    ctx.beginPath(); ctx.arc(f.x, f.y, f.s, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (p.flash > 0 && !view.attract) {
    const w = p.special && p.useSpecial ? p.special.id : 'pistol', tip = gunLength(w, p.power) + 9;
    drawMuzzle(ctx, p.x + Math.cos(p.ang) * tip, p.y + Math.sin(p.ang) * tip, p.ang, (w === 'shotgun' ? 12 : 7) + p.power, p.flash / 0.06);
  }
  for (const e of g.enemies) {
    if (e.flash > 0 && inView(e.x, e.y)) drawMuzzle(ctx, e.x + Math.cos(e.ang) * (e.r + 18), e.y + Math.sin(e.ang) * (e.r + 18), e.ang, 6, e.flash / 0.06);
  }
  if (g.popups.length) {
    ctx.textAlign = 'center';
    for (const u of g.popups) {
      const k = u.life / u.max, pop = u.big && !reducedMotion ? 1 + Math.max(0, k - 0.8) * 2.5 : 1;
      ctx.font = u.big ? `${Math.round(22 * pop)}px "Saira Stencil One",Impact,sans-serif` : '600 13px "IBM Plex Mono",monospace';
      ctx.globalAlpha = Math.min(1, k * 2.5);
      ctx.fillStyle = 'rgba(5,6,9,.85)'; ctx.fillText(u.text, u.x + 1.5, u.y + 1.5);
      ctx.fillStyle = u.c; ctx.fillText(u.text, u.x, u.y);
    }
    ctx.globalAlpha = 1;
  }
  if (p.target && !p.target.dead && !view.attract) drawReticle(ctx, p.target.x, p.target.y, p.target.r + 7, g.t);

  // Screen-space overlays
  toScreen();
  if (g.stage.theme.rain) drawRain(ctx, g, view);
  if (!view.attract) {
    drawScreenFx(ctx, g, view);
    drawZoneArrow(ctx, g, view, (p.x - cam.x) * Z, (p.y - cam.y) * Z);
    drawMinimap(mctx, g);
  }
}

/** Amber corner brackets around the auto-aim target. */
function drawReticle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, t: number) {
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
