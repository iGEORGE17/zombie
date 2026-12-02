import { FIREPOWER, type WeaponId, isHuman } from '../config';
import { reducedMotion } from '../core/env';
import type { Casing, Corpse, Decal, Enemy, Game, Ghost, Item, Player } from '../game/types';

type Ctx = CanvasRenderingContext2D;

/** Ragged clothing colours; each zombie picks one by its `tint`. */
const CLOTHES = [
  '#4b5563', '#5b4636', '#3f4f5e', '#6b3a3a', '#4a5a3a', '#5e5a4e', '#3b3b46', '#5f5070',
  '#2f4f4f', '#6e6046', '#4e3b52', '#556b5f', '#6d4c41', '#37474f', '#585858', '#7b5e57',
];
const SKIN: Record<string, string> = {
  walker: '#8d9c6f', runner: '#9fa36f', brute: '#71825c', spitter: '#a3a865', bloater: '#a9b48a', patient0: '#c9cbb6',
};

const ell = (ctx: Ctx, x: number, y: number, rx: number, ry: number) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 7); ctx.fill(); };
const circ = (ctx: Ctx, x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); };
const line = (ctx: Ctx, x0: number, y0: number, x1: number, y1: number) => { ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); };

/** Soft contact shadow, offset down-right (light from the top-left), in world space. */
export function shadow(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = 'rgba(0,0,0,.38)';
  ell(ctx, x + 3, y + 4, r * 1.05, r * 0.85);
}

/** Two feet swinging along the facing direction (local space, facing +x). */
function feet(ctx: Ctx, r: number, step: number, color: string, stride = 0.45) {
  const s = Math.sin(step) * r * stride;
  ctx.fillStyle = color;
  ell(ctx, s, -r * 0.42, r * 0.32, r * 0.2);
  ell(ctx, -s, r * 0.42, r * 0.32, r * 0.2);
}

export function drawPlayer(ctx: Ctx, p: Player) {
  shadow(ctx, p.x, p.y, p.r);
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
  const r = p.r, bob = reducedMotion ? 0 : Math.abs(Math.sin(p.step)) * 0.6;
  if (p.swing > 0) {
    const k = 1 - p.swing / 0.18;
    ctx.strokeStyle = 'rgba(230,226,214,.7)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(0, 0, 40, -2 + k * 2, -1 + k * 2); ctx.stroke();
  }
  feet(ctx, r, p.step, '#1f1a16');
  const w: WeaponId | 'pistol' = p.special && p.useSpecial ? p.special.id : 'pistol';
  // Backpack (a fuel tank with the flamethrower)
  if (w === 'flamer') {
    ctx.fillStyle = '#c0392b'; ctx.fillRect(-r * 1.15, -r * 0.6, r * 0.7, r * 1.2);
    ctx.fillStyle = '#e8634f'; ctx.fillRect(-r * 1.1, -r * 0.5, r * 0.18, r);
  } else {
    ctx.fillStyle = '#3e4a30'; ctx.fillRect(-r * 1.05, -r * 0.55, r * 0.6, r * 1.1);
    ctx.fillStyle = '#56653f'; ctx.fillRect(-r * 1.0, -r * 0.45, r * 0.25, r * 0.9);
  }
  drawGun(ctx, w, p.power);
  // Arms reaching to the gun
  ctx.strokeStyle = '#b8762e'; ctx.lineWidth = 4.2; ctx.lineCap = 'round';
  line(ctx, 0, -r * 0.7, 9, -2.5);
  line(ctx, 0, r * 0.7, 13, 2);
  ctx.fillStyle = '#d6a77c'; circ(ctx, 9, -2.5, 2.4); circ(ctx, 13, 2, 2.4);
  // Jacket (amber: the player always reads as the warm colour)
  ctx.fillStyle = '#d99a3f'; ell(ctx, -1, 0, r * 0.68 + bob * 0.2, r);
  ctx.fillStyle = '#b77d2c'; ell(ctx, -3, 0, r * 0.3, r * 0.75);
  // Head: dark hair, teal headband
  ctx.fillStyle = '#2d2118'; circ(ctx, 2, 0, r * 0.5);
  ctx.strokeStyle = '#5fe3d0'; ctx.lineWidth = 1.8;
  ctx.beginPath(); ctx.arc(2, 0, r * 0.5, -1.2, 1.2); ctx.stroke();
  ctx.restore();
}

/** How far the muzzle sits in front of the player for each weapon (for the flash). */
export const gunLength = (w: WeaponId | 'pistol', power: number) =>
  w === 'pistol' ? 15 + power * 2.5 : { shotgun: 26, smg: 18, flamer: 22, launcher: 24 }[w];

/** The gun in the player's hands (local space, facing +x). */
function drawGun(ctx: Ctx, w: WeaponId | 'pistol', lv: number) {
  const gl = gunLength(w, lv);
  if (w === 'pistol') {
    ctx.fillStyle = '#2a2c31'; ctx.fillRect(6, -2.8, gl, 5.6);
    ctx.fillStyle = lv >= 3 ? '#ffb547' : '#9aa0aa'; ctx.fillRect(8, -1.6, gl - 6, 1.6);
    if (FIREPOWER.levels[lv].shots > 1) { ctx.fillStyle = '#2a2c31'; ctx.fillRect(10, -5.5, gl - 8, 2.4); }
  } else if (w === 'shotgun') {
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(2, -3, 10, 6); // stock
    ctx.fillStyle = '#25272c'; ctx.fillRect(10, -3.2, gl - 4, 2.8); ctx.fillRect(10, 0.4, gl - 4, 2.8);
    ctx.fillStyle = '#6b4a2e'; ctx.fillRect(16, -3.6, 6, 7.2); // pump
  } else if (w === 'smg') {
    ctx.fillStyle = '#1f2125'; ctx.fillRect(6, -3, gl, 6);
    ctx.fillStyle = '#3a3d44'; ctx.fillRect(12, 2.5, 4, 6); // magazine
    ctx.fillStyle = '#9aa0aa'; ctx.fillRect(9, -1.4, gl - 6, 1.4);
  } else if (w === 'flamer') {
    ctx.fillStyle = '#3a3d44'; ctx.fillRect(6, -3, gl - 4, 6);
    ctx.fillStyle = '#7b6a5a'; ctx.fillRect(gl, -2.2, 4, 4.4); // nozzle
    ctx.fillStyle = '#ffb347'; ctx.fillRect(gl + 3, -1, 2, 2); // pilot light
  } else {
    ctx.fillStyle = '#4a5530'; ctx.fillRect(4, -4.2, gl, 8.4);
    ctx.fillStyle = '#2d3320'; ctx.fillRect(gl, -4.6, 4, 9.2);
    ctx.fillStyle = '#6a7a40'; ctx.fillRect(8, -4.2, 3, 8.4);
  }
}

/** A fading amber copy of the player left along a dash. */
export function drawGhost(ctx: Ctx, gh: Ghost, r: number) {
  ctx.save(); ctx.globalAlpha = Math.max(0, gh.life / 0.22) * 0.35;
  ctx.translate(gh.x, gh.y); ctx.rotate(gh.ang);
  ctx.fillStyle = '#ffcf7d'; ell(ctx, -1, 0, r * 0.7, r);
  ctx.restore(); ctx.globalAlpha = 1;
}

/** Star-shaped muzzle flash at the gun tip (drawn in the glow pass). */
export function drawMuzzle(ctx: Ctx, x: number, y: number, ang: number, size: number, k: number) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
  ctx.globalAlpha = Math.min(1, k * 1.4);
  ctx.fillStyle = '#ffe9b0';
  ctx.beginPath();
  ctx.moveTo(size * 1.8, 0); ctx.lineTo(size * 0.3, size * 0.45); ctx.lineTo(0, size * 0.9);
  ctx.lineTo(-size * 0.2, 0); ctx.lineTo(0, -size * 0.9); ctx.lineTo(size * 0.3, -size * 0.45); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#fff'; circ(ctx, size * 0.2, 0, size * 0.35);
  ctx.restore(); ctx.globalAlpha = 1;
}

export function drawEnemy(ctx: Ctx, e: Enemy, t: number) {
  shadow(ctx, e.x, e.y, e.r);
  ctx.save(); ctx.translate(e.x, e.y); ctx.rotate(e.ang);
  const flash = e.hit > 0;
  // Squash on hit
  if (flash && !reducedMotion) ctx.scale(0.86, 1.12);
  if (e.kind === 'abomination') drawAbomination(ctx, e, flash, t);
  else if (e.kind === 'matriarch') drawMatriarch(ctx, e, flash, t);
  else if (e.kind === 'patient0') drawPatient0(ctx, e, flash, t);
  else if (e.kind === 'bloater') drawBloater(ctx, e, flash, t);
  else if (isHuman(e.kind)) drawHuman(ctx, e, flash, t);
  else drawZombie(ctx, e, flash, t);
  ctx.restore();
}

function drawZombie(ctx: Ctx, e: Enemy, flash: boolean, t: number) {
  const r = e.r, W = flash ? '#fff' : null, skin = W ?? SKIN[e.kind], cloth = W ?? CLOTHES[e.tint % CLOTHES.length];
  const runner = e.kind === 'runner', brute = e.kind === 'brute', lean = runner ? r * 0.3 : 0;
  const sw = reducedMotion ? 0 : Math.sin(e.wob) * 3;
  // A runner about to pounce crouches low with a red flare round it: the tell to sidestep or dash.
  if (e.windup > 0) {
    ctx.strokeStyle = `rgba(255,80,50,${reducedMotion ? 0.75 : 0.5 + 0.4 * Math.sin(e.windup * 40)})`; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(0, 0, r + 5, 0, 7); ctx.stroke();
    ctx.scale(0.78, 1.15);
  }
  feet(ctx, r, e.step, W ?? '#1e1d1a', runner ? 0.6 : 0.35);
  // Reaching arms
  ctx.strokeStyle = skin; ctx.lineWidth = brute ? 7 : 4.5; ctx.lineCap = 'round';
  line(ctx, 2 + lean, -r * 0.72, r + 7 + lean, -r * 0.45 + sw);
  line(ctx, 2 + lean, r * 0.72, r + 7 + lean, r * 0.45 - sw);
  ctx.fillStyle = skin; circ(ctx, r + 7 + lean, -r * 0.45 + sw, brute ? 3.6 : 2.6); circ(ctx, r + 7 + lean, r * 0.45 - sw, brute ? 3.6 : 2.6);
  // Torso: torn shirt
  ctx.fillStyle = cloth; ell(ctx, lean * 0.4, 0, r * (brute ? 0.82 : 0.66), r);
  if (!W) {
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    circ(ctx, -r * 0.2, -r * 0.4, r * 0.18); circ(ctx, r * 0.1, r * 0.5, r * 0.14);
    ctx.fillStyle = 'rgba(120,30,25,.45)'; circ(ctx, r * 0.15, -r * 0.2, r * 0.16);
  }
  if (brute && !W) { ctx.strokeStyle = '#2a2622'; ctx.lineWidth = 2.5; line(ctx, -r * 0.6, -r * 0.8, r * 0.5, r * 0.8); }
  // Head
  const hx = r * 0.3 + lean;
  ctx.fillStyle = skin; circ(ctx, hx, 0, r * (brute ? 0.46 : 0.5));
  if (!W) {
    ctx.fillStyle = 'rgba(40,50,30,.5)'; circ(ctx, hx - r * 0.12, -r * 0.08, r * 0.28);
    ctx.fillStyle = '#ff4a2e'; ctx.fillRect(hx + r * 0.22, -r * 0.24, 2.2, 2.2); ctx.fillRect(hx + r * 0.22, r * 0.1, 2.2, 2.2);
  }
  // Spitter: swollen, pulsing throat sac
  if (e.kind === 'spitter') {
    const s = reducedMotion ? 1 : 1 + Math.sin(t * 6 + e.wob) * 0.12;
    ctx.fillStyle = W ?? '#cbd85a'; circ(ctx, hx + r * 0.5, 0, r * 0.4 * s);
    if (!W) { ctx.fillStyle = 'rgba(255,255,200,.35)'; circ(ctx, hx + r * 0.42, -r * 0.12, r * 0.14); }
  }
}

/**
 * Ash Crew: gas mask, red bandana (their tell), rifle. Torch: holds a lit bottle instead of a rifle.
 * Kane: bigger, long coat, amber trim. Vex: long red coat, fuel tank on his back, sawn-off shotgun.
 */
function drawHuman(ctx: Ctx, e: Enemy, flash: boolean, t: number) {
  const r = e.r, kane = e.kind === 'kane', vex = e.kind === 'vex', torch = e.kind === 'torch', W = flash ? '#fff' : null;
  const coat = kane ? '#2b2c36' : vex ? '#6a2620' : '#3d3431';
  feet(ctx, r, e.step, W ?? '#151515', 0.4);
  if (kane || vex) { ctx.fillStyle = W ?? (vex ? '#4a1a16' : '#1e2029'); ell(ctx, -r * 0.25, 0, r * 0.95, r * 1.05); }
  if (vex) {
    // Fuel tank on the back
    ctx.fillStyle = W ?? '#8a6a2a'; ctx.fillRect(-r * 1.15, -r * 0.45, r * 0.55, r * 0.9);
    ctx.fillStyle = W ?? '#c99a3a'; ctx.fillRect(-r * 1.1, -r * 0.4, r * 0.15, r * 0.8);
  }
  if (torch) {
    // Bottle with a burning rag, held out front
    ctx.fillStyle = W ?? '#3f6b4a'; ctx.fillRect(9, 3, 8, 4);
    if (!W) {
      const f = reducedMotion ? 1 : 0.8 + Math.sin(t * 20 + e.wob) * 0.25;
      ctx.fillStyle = '#ffb347'; circ(ctx, 19, 5, 3 * f);
      ctx.fillStyle = '#fff1b8'; circ(ctx, 19, 5, 1.4 * f);
    }
  } else {
    ctx.fillStyle = W ?? '#121317'; ctx.fillRect(4, -2.8, kane ? 26 : vex ? 18 : 20, vex ? 7 : 5.6);
    ctx.fillStyle = W ?? '#3a2a1e'; ctx.fillRect(-2, -2.2, 8, 4.4);
  }
  // Arms
  ctx.strokeStyle = W ?? coat; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  line(ctx, 0, -r * 0.7, 10, -2.5);
  line(ctx, 0, r * 0.7, torch ? 11 : 16, torch ? 5 : 2);
  // Torso
  ctx.fillStyle = W ?? coat; ell(ctx, 0, 0, r * 0.66, r);
  if (!W) {
    ctx.fillStyle = kane ? '#ffb547' : vex ? '#ff7a3c' : '#28221f';
    if (kane || vex) { ctx.fillRect(-r * 0.2, -r * 0.95, r * 0.4, 3); ctx.fillRect(-r * 0.2, r * 0.95 - 3, r * 0.4, 3); }
    else ctx.fillRect(-r * 0.45, -r * 0.6, r * 0.6, r * 1.2); // vest
  }
  // Head: red bandana (the Ash Crew tell), gas mask facing forward
  ctx.fillStyle = W ?? (kane ? '#ffb547' : '#d1453b'); circ(ctx, 1, 0, r * 0.55);
  if (!W) {
    ctx.fillStyle = '#26282c'; ell(ctx, r * 0.32, 0, r * 0.26, r * 0.42);
    ctx.fillStyle = vex ? '#ff9a5a' : '#7f9a9a'; circ(ctx, r * 0.4, -r * 0.18, r * 0.1); circ(ctx, r * 0.4, r * 0.18, r * 0.1);
  }
  if ((kane || vex) && !W) {
    ctx.strokeStyle = vex ? 'rgba(255,110,60,.8)' : 'rgba(255,181,71,.8)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 0, r + 5, 0, 7); ctx.stroke();
  }
}

/** Bloater: a huge, swollen body covered in pustules; it throbs faster as it closes in. */
function drawBloater(ctx: Ctx, e: Enemy, flash: boolean, t: number) {
  const r = e.r, W = flash ? '#fff' : null, skin = W ?? SKIN.bloater;
  const throb = reducedMotion ? 1 : 1 + Math.sin(t * 5 + e.wob) * 0.06;
  feet(ctx, r, e.step, W ?? '#1e1d1a', 0.25);
  ctx.strokeStyle = skin; ctx.lineWidth = 5; ctx.lineCap = 'round';
  line(ctx, 2, -r * 0.8, r * 0.9, -r * 0.7);
  line(ctx, 2, r * 0.8, r * 0.9, r * 0.7);
  ctx.fillStyle = skin; circ(ctx, 0, 0, r * throb);
  if (!W) {
    ctx.fillStyle = 'rgba(70,90,40,.35)'; circ(ctx, -r * 0.2, r * 0.2, r * 0.6);
    ctx.fillStyle = '#d8de6a';
    for (const [px, py, pr] of [[-r * 0.4, -r * 0.4, 3.6], [r * 0.1, r * 0.55, 3], [-r * 0.6, r * 0.25, 2.6], [r * 0.25, -r * 0.5, 2.4], [-r * 0.05, -r * 0.05, 2]]) {
      circ(ctx, px, py, pr * throb);
    }
    ctx.fillStyle = 'rgba(255,255,220,.45)'; circ(ctx, -r * 0.42, -r * 0.44, 1.3);
  }
  ctx.fillStyle = W ?? '#8f9a70'; circ(ctx, r * 0.72, 0, r * 0.36);
  if (!W) { ctx.fillStyle = '#ff4a2e'; ctx.fillRect(r * 0.86, -3, 2.2, 2.2); ctx.fillRect(r * 0.86, 1, 2.2, 2.2); }
}

/** Patient Zero: gaunt, in a hospital gown, glowing green veins; a green ring pulses before an acid nova. */
function drawPatient0(ctx: Ctx, e: Enemy, flash: boolean, t: number) {
  const r = e.r, W = flash ? '#fff' : null, skin = W ?? SKIN.patient0, sw = reducedMotion ? 0 : Math.sin(e.wob) * 4;
  if (e.windup > 0) {
    ctx.strokeStyle = `rgba(180,240,90,${0.5 + 0.5 * Math.sin(e.windup * 30)})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, r + 9, 0, 7); ctx.stroke();
  }
  feet(ctx, r, e.step, W ?? '#2a2a28', 0.45);
  ctx.strokeStyle = skin; ctx.lineWidth = 5; ctx.lineCap = 'round';
  line(ctx, 3, -r * 0.7, r + 10, -r * 0.5 + sw);
  line(ctx, 3, r * 0.7, r + 10, r * 0.5 - sw);
  ctx.fillStyle = W ?? '#9fb8c8'; ell(ctx, 0, 0, r * 0.7, r); // gown
  if (!W) {
    ctx.fillStyle = '#7f98a8'; ctx.fillRect(-r * 0.6, -1.5, r * 1.1, 3);
    // Veins glow brighter with each split
    const glow = 0.45 + e.phase * 0.2 + (reducedMotion ? 0 : Math.sin(t * 6) * 0.1);
    ctx.strokeStyle = `rgba(170,240,90,${glow})`; ctx.lineWidth = 1.6;
    line(ctx, -r * 0.5, -r * 0.6, r * 0.1, -r * 0.1); line(ctx, -r * 0.4, r * 0.7, r * 0.15, r * 0.15);
    if (e.phase > 0) line(ctx, -r * 0.6, 0, r * 0.2, r * 0.05);
  }
  ctx.fillStyle = skin; circ(ctx, r * 0.35, 0, r * 0.48);
  if (!W) {
    ctx.fillStyle = 'rgba(60,70,50,.45)'; circ(ctx, r * 0.22, -r * 0.1, r * 0.26);
    ctx.fillStyle = '#c8ff6a'; ctx.fillRect(r * 0.55, -r * 0.24, 2.6, 2.6); ctx.fillRect(r * 0.55, r * 0.1, 2.6, 2.6);
  }
}

/** The Matriarch: a hulking queen with egg sacs and four arms; she burns red once enraged. */
function drawMatriarch(ctx: Ctx, e: Enemy, flash: boolean, t: number) {
  const r = e.r, rage = e.phase > 0, W = flash ? '#fff' : null;
  const body = W ?? (rage ? '#7a3b42' : '#5a4a63'), limb = W ?? (rage ? '#8e4a4a' : '#6b5a74');
  const sw = reducedMotion ? 0 : Math.sin(e.wob * 0.7) * 5, pulse = reducedMotion ? 1 : 1 + Math.sin(t * (rage ? 7 : 4) + e.wob) * 0.12;
  if (e.windup > 0) {
    ctx.strokeStyle = `rgba(255,70,50,${0.5 + 0.5 * Math.sin(e.windup * 30)})`; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, r + 11, 0, 7); ctx.stroke();
  }
  if (rage && !W) {
    const halo = ctx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 1.7);
    halo.addColorStop(0, 'rgba(255,70,50,.35)'); halo.addColorStop(1, 'rgba(255,70,50,0)');
    ctx.fillStyle = halo; circ(ctx, 0, 0, r * 1.7);
  }
  feet(ctx, r, e.step, W ?? '#241c28', 0.3);
  ctx.strokeStyle = limb; ctx.lineCap = 'round';
  ctx.lineWidth = 11;
  line(ctx, 4, -r * 0.75, r + 18, -r * 0.6 + sw);
  line(ctx, 4, r * 0.75, r + 18, r * 0.6 - sw);
  ctx.lineWidth = 7;
  line(ctx, -r * 0.2, -r * 0.85, r * 0.4, -r * 1.35 - sw * 0.5);
  line(ctx, -r * 0.2, r * 0.85, r * 0.4, r * 1.35 + sw * 0.5);
  ctx.fillStyle = W ?? '#3a2e40'; circ(ctx, r + 18, -r * 0.6 + sw, 6.5); circ(ctx, r + 18, r * 0.6 - sw, 6.5);
  // Egg sacs on her back
  if (!W) {
    ctx.fillStyle = rage ? '#d98a5a' : '#c9b46a';
    for (const [px, py, pr] of [[-r * 0.95, -r * 0.35, 7], [-r * 1.05, r * 0.2, 6], [-r * 0.75, r * 0.55, 5.5], [-r * 0.7, -r * 0.7, 5]]) circ(ctx, px, py, pr * pulse);
  }
  ctx.fillStyle = body; circ(ctx, 0, 0, r);
  if (!W) {
    ctx.fillStyle = 'rgba(0,0,0,.25)'; circ(ctx, -r * 0.25, 0, r * 0.6);
    // Bone ridge
    ctx.fillStyle = '#d9cfb8';
    for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(-r * 0.2, k * r * 0.22 - 3); ctx.lineTo(-r * 0.55, k * r * 0.22); ctx.lineTo(-r * 0.2, k * r * 0.22 + 3); ctx.fill(); }
  }
  ctx.fillStyle = W ?? '#2c2230'; circ(ctx, r * 0.4, 0, r * 0.42);
  if (!W) {
    ctx.fillStyle = rage ? '#ffd24a' : '#ff5a3c';
    ctx.fillRect(r * 0.58, -7, 4, 3); ctx.fillRect(r * 0.58, 4, 4, 3); ctx.fillRect(r * 0.66, -1.5, 3, 3);
  }
}

/** Giant mutated zombie; a red ring pulses during its charge wind-up. */
function drawAbomination(ctx: Ctx, e: Enemy, flash: boolean, t: number) {
  const r = e.r, c = flash ? '#fff' : '#5d6b48', sw = reducedMotion ? 0 : Math.sin(e.wob * 0.7) * 5;
  if (e.windup > 0) {
    ctx.strokeStyle = `rgba(255,70,50,${0.5 + 0.5 * Math.sin(e.windup * 30)})`; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.arc(0, 0, r + 10, 0, 7); ctx.stroke();
  }
  feet(ctx, r, e.step, flash ? '#fff' : '#2c3324', 0.3);
  ctx.strokeStyle = c; ctx.lineWidth = 11; ctx.lineCap = 'round';
  line(ctx, 4, -r * 0.75, r + 16, -r * 0.6 + sw);
  line(ctx, 4, r * 0.75, r + 16, r * 0.6 - sw);
  ctx.fillStyle = flash ? '#fff' : '#4a5539';
  circ(ctx, r + 16, -r * 0.6 + sw, 6); circ(ctx, r + 16, r * 0.6 - sw, 6);
  ctx.fillStyle = c; circ(ctx, 0, 0, r);
  // Pulsing growths
  const pulse = reducedMotion ? 1 : 1 + Math.sin(t * 4 + e.wob) * 0.15;
  ctx.fillStyle = flash ? '#fff' : '#8a9c50';
  for (const [px, py, pr] of [[-r * 0.45, -r * 0.4, 6], [-r * 0.2, r * 0.5, 5], [-r * 0.6, r * 0.15, 4.5], [r * 0.05, -r * 0.62, 3.5]]) {
    circ(ctx, px, py, pr * pulse);
  }
  if (!flash) { ctx.fillStyle = 'rgba(200,230,120,.35)'; circ(ctx, -r * 0.48, -r * 0.44, 2.5 * pulse); }
  ctx.fillStyle = '#323b2b'; circ(ctx, r * 0.35, 0, r * 0.45);
  ctx.fillStyle = '#ff5a3c'; ctx.fillRect(r * 0.5, -6, 4, 3); ctx.fillRect(r * 0.5, 3, 4, 3);
  if (!flash) { ctx.fillStyle = '#1c1f17'; ctx.fillRect(r * 0.62, -3, 6, 6); }
}

const CORPSE_CLOTH: Partial<Record<string, string>> = {
  scav: '#3d3431', torch: '#3d3431', kane: '#2b2c36', vex: '#6a2620', abomination: '#4c5a3b',
  matriarch: '#5a4a63', patient0: '#9fb8c8', bloater: '#8f9a70',
};
const CORPSE_SKIN: Partial<Record<string, string>> = { abomination: '#5d6b48', matriarch: '#6b5a74' };

/** A body on the ground: stretched out along the killing blow, fading at the end of its life. */
export function drawCorpse(ctx: Ctx, c: Corpse) {
  const a = Math.min(1, c.life / 1.5) * 0.9;
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a; ctx.translate(c.x, c.y); ctx.rotate(c.ang);
  const r = c.r, human = isHuman(c.kind), big = c.kind === 'abomination' || c.kind === 'matriarch';
  const cloth = CORPSE_CLOTH[c.kind] ?? CLOTHES[c.tint % CLOTHES.length];
  const skin = human ? '#3a2f2c' : CORPSE_SKIN[c.kind] ?? SKIN[c.kind];
  ctx.strokeStyle = skin; ctx.lineWidth = big ? 10 : 4; ctx.lineCap = 'round';
  line(ctx, -r * 0.1, -r * 0.6, -r * 0.6, -r * 1.25);
  line(ctx, -r * 0.1, r * 0.6, r * 0.5, r * 1.2);
  ctx.fillStyle = '#1a1a18'; ell(ctx, -r * 1.05, -r * 0.3, r * 0.3, r * 0.18); ell(ctx, -r * 1.0, r * 0.35, r * 0.3, r * 0.18);
  ctx.fillStyle = cloth; ell(ctx, 0, 0, r * 1.05, r * 0.72);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ell(ctx, -r * 0.2, 0, r * 0.6, r * 0.4);
  ctx.fillStyle = human ? (c.kind === 'kane' ? '#ffb547' : '#9e3a32') : skin; circ(ctx, r * 0.95, 0, r * 0.46);
  ctx.restore(); ctx.globalAlpha = 1;
}

export function drawDecal(ctx: Ctx, d: Decal) {
  ctx.fillStyle = d.c;
  if (d.ang === undefined) { circ(ctx, d.x, d.y, d.r); return; }
  ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r * (d.stretch ?? 1), d.r * 0.8, d.ang, 0, 7); ctx.fill();
}

/** Collectible pieces beyond the journal page: fuse, keycard, fuel canister, data drive. */
function drawPiece(ctx: Ctx, style: string) {
  if (style === 'fuse') {
    // Relay fuse: ceramic body, copper caps, glowing filament window
    ctx.rotate(-0.5); ctx.fillStyle = '#d8d2c4'; ctx.fillRect(-5, -9, 10, 18);
    ctx.fillStyle = '#c07a3c'; ctx.fillRect(-6, -11, 12, 4); ctx.fillRect(-6, 7, 12, 4);
    ctx.fillStyle = '#ffb547'; ctx.fillRect(-2, -5, 4, 10);
  } else if (style === 'keycard') {
    ctx.rotate(-0.3); ctx.fillStyle = '#e9eef0'; ctx.fillRect(-10, -7, 20, 14);
    ctx.fillStyle = '#3f8f6a'; ctx.fillRect(-10, -7, 20, 4);
    ctx.fillStyle = '#ffb547'; ctx.fillRect(-7, 0, 6, 4);
    ctx.fillStyle = '#5a6670'; ctx.fillRect(2, 0, 6, 1.4); ctx.fillRect(2, 3, 5, 1.4);
  } else if (style === 'canister') {
    ctx.rotate(0.25); ctx.fillStyle = '#c0392b'; ctx.fillRect(-7, -9, 14, 18);
    ctx.fillStyle = '#8e2a20'; ctx.fillRect(-7, -1, 14, 2);
    ctx.fillStyle = '#d9d2c0'; ctx.fillRect(2, -12, 4, 4);
    ctx.strokeStyle = '#2a2622'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-5, -10); ctx.lineTo(0, -12); ctx.stroke();
  } else {
    // Data drive: dark casing, glowing status strip
    ctx.rotate(-0.4); ctx.fillStyle = '#2a2a36'; ctx.fillRect(-9, -6, 18, 12);
    ctx.fillStyle = '#c88cff'; ctx.fillRect(-7, -1, 10, 2);
    ctx.fillStyle = '#9aa0b0'; ctx.fillRect(6, -4, 3, 8);
  }
}

/** Final pickups of Stages 3–5 (Stage 1's antidote and Stage 2's console are drawn inline). */
function drawGoal(ctx: Ctx, style: string, unlocked: boolean, t: number) {
  if (style === 'sample') {
    // Strain sample: cryo canister with a green core
    ctx.fillStyle = '#2b3438'; ctx.fillRect(-9, -13, 18, 26);
    ctx.fillStyle = '#aaeb6e'; ctx.fillRect(-5, -9, 10, 18);
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.fillRect(-4, -8, 2, 16);
    ctx.fillStyle = '#9aa6aa'; ctx.fillRect(-10, -15, 20, 3); ctx.fillRect(-10, 12, 20, 3);
  } else if (style === 'boat') {
    // Motor launch seen from above
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = '#d9d4c6';
    ctx.beginPath(); ctx.moveTo(0, -26); ctx.quadraticCurveTo(12, -12, 11, 18); ctx.lineTo(-11, 18); ctx.quadraticCurveTo(-12, -12, 0, -26); ctx.fill();
    ctx.fillStyle = '#3a6a9a'; ctx.fillRect(-7, -4, 14, 10);
    ctx.fillStyle = unlocked ? '#78beff' : '#2a3a4a'; ctx.fillRect(-5, -2, 10, 3);
    ctx.fillStyle = '#2a2622'; ctx.fillRect(-4, 18, 8, 4);
  } else {
    // Cure synthesiser: ring of tanks around a glowing core
    const spin = reducedMotion ? 0 : t * 1.5;
    ctx.fillStyle = '#2a2436'; ctx.beginPath(); ctx.arc(0, 0, 16, 0, 7); ctx.fill();
    for (let k = 0; k < 4; k++) {
      const a = spin + (k * Math.PI) / 2;
      ctx.fillStyle = unlocked ? '#5fe3d0' : '#4a4060';
      ctx.beginPath(); ctx.arc(Math.cos(a) * 10, Math.sin(a) * 10, 3.5, 0, 7); ctx.fill();
    }
    ctx.fillStyle = unlocked ? '#e6c8ff' : '#7a5a9a'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill();
  }
  if (!unlocked) { ctx.strokeStyle = '#e2483d'; ctx.lineWidth = 2; ctx.strokeRect(-18, -18, 36, 36); }
}

export function drawCasing(ctx: Ctx, k: Casing) {
  ctx.save(); ctx.translate(k.x, k.y); ctx.rotate(k.rot);
  ctx.globalAlpha = Math.min(1, k.life / 0.6);
  ctx.fillStyle = '#d9ad4e'; ctx.fillRect(-2, -0.9, 4, 1.8);
  ctx.restore(); ctx.globalAlpha = 1;
}

/** Objective items (pieces, goal) are drawn in the `glow` pass, above the darkness. */
export function drawItem(ctx: Ctx, g: Game, it: Item, glow: boolean) {
  const bob = reducedMotion ? 0 : Math.sin(g.t * 3 + it.x) * 1.5;
  if (!glow) { ctx.fillStyle = 'rgba(0,0,0,.4)'; ell(ctx, it.x + 2, it.y + 6, 9, 4); }
  ctx.save(); ctx.translate(it.x, it.y + bob);
  if (glow) {
    const c = it.type === 'piece' ? '255,181,71' : g.stage.theme.goalRgb;
    const pulse = reducedMotion ? 1 : 1 + Math.sin(g.t * 4) * 0.12;
    const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 50 * pulse);
    halo.addColorStop(0, `rgba(${c},.6)`); halo.addColorStop(1, `rgba(${c},0)`);
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, 50 * pulse, 0, 7); ctx.fill();
    // Rising sparkles
    if (!reducedMotion) for (let k = 0; k < 3; k++) {
      const ph = (g.t * 0.8 + k / 3) % 1;
      ctx.fillStyle = `rgba(${c},${(1 - ph) * 0.9})`;
      circ(ctx, Math.sin(k * 2.4 + g.t) * 10, 8 - ph * 34, 1.6);
    }
    if (it.type === 'piece') {
      if (g.stage.piece.style === 'page') {
        ctx.rotate(0.2); ctx.fillStyle = '#efe6cf'; ctx.fillRect(-8, -10, 16, 20);
        ctx.fillStyle = '#7a6a4a'; for (let k = 0; k < 4; k++) ctx.fillRect(-5.5, -6 + k * 4, 11, 1.2);
        ctx.fillStyle = '#c0392b'; ctx.fillRect(3, -9, 3, 5);
      } else drawPiece(ctx, g.stage.piece.style);
    } else if (g.stage.goalItem.style === 'antidote') {
      ctx.fillStyle = '#1b2b2c'; ctx.fillRect(-10, -14, 20, 28);
      ctx.fillStyle = '#5fe3d0'; ctx.fillRect(-6, -10, 12, 20);
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(-5, -9, 3, 18);
      if (!g.boss.dead) { ctx.strokeStyle = '#e2483d'; ctx.lineWidth = 2; ctx.strokeRect(-14, -18, 28, 36); }
    } else if (g.stage.goalItem.style !== 'console') drawGoal(ctx, g.stage.goalItem.style, g.boss.dead, g.t);
    else {
      // Broadcast console: switch lights up once the boss is dead
      ctx.fillStyle = '#26201e'; ctx.fillRect(-14, -10, 28, 20);
      ctx.fillStyle = g.boss.dead ? '#ffb547' : '#5a2a24'; ctx.fillRect(-10, -6, 12, 7);
      ctx.fillStyle = g.boss.dead ? '#5fe3d0' : '#3a2e2a'; ctx.fillRect(5, -6, 5, 12);
      if (!g.boss.dead) { ctx.strokeStyle = '#e2483d'; ctx.lineWidth = 2; ctx.strokeRect(-18, -14, 36, 28); }
    }
    ctx.restore();
    return;
  }
  if (it.type === 'ammo') {
    ctx.fillStyle = '#4f5530'; ctx.fillRect(-9, -7, 18, 14);
    ctx.strokeStyle = '#6c7442'; ctx.lineWidth = 1.5; ctx.strokeRect(-8.25, -6.25, 16.5, 12.5);
    ctx.fillStyle = '#ffb547'; ctx.fillRect(-5, -4, 2.2, 8); ctx.fillRect(-1.1, -4, 2.2, 8); ctx.fillRect(2.8, -4, 2.2, 8);
  } else if (it.type === 'med') {
    ctx.fillStyle = '#efebe0'; ctx.fillRect(-9, -8, 18, 16);
    ctx.fillStyle = '#e2483d'; ctx.fillRect(-2.2, -5.5, 4.4, 11); ctx.fillRect(-5.5, -2.2, 11, 4.4);
  } else if (it.type === 'vial') {
    ctx.fillStyle = 'rgba(170,220,110,.3)'; circ(ctx, 0, 0, 12);
    ctx.fillStyle = '#a6d06c'; ctx.fillRect(-3.5, -7, 7, 14);
    ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.fillRect(-2.5, -6, 1.6, 11);
    ctx.fillStyle = '#cfd3da'; ctx.fillRect(-3.5, -10, 7, 3);
  } else if (it.type === 'weapon') {
    // Military crate with the weapon's silhouette stencilled on the lid
    const pulse = reducedMotion ? 0.5 : (Math.sin(g.t * 4 + it.x) + 1) / 2;
    ctx.strokeStyle = `rgba(255,210,122,${0.35 + pulse * 0.4})`; ctx.lineWidth = 2;
    ctx.strokeRect(-15, -11, 30, 22);
    ctx.fillStyle = '#3f5a34'; ctx.fillRect(-13, -9, 26, 18);
    ctx.fillStyle = '#4f6e40'; ctx.fillRect(-13, -9, 26, 4);
    ctx.save(); ctx.scale(0.55, 0.55); ctx.translate(-14, 1);
    drawGun(ctx, it.w ?? 'shotgun', 0);
    ctx.restore();
  }
  ctx.restore();
}
