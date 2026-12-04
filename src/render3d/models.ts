import { type EnemyKind, FIREPOWER, KIND, PLAYER } from '../config';
import { reducedMotion } from '../core/env';
import { type ActorState, type PartDef, type Pose, type RigDef, ball, box, limb, merge, tube } from './rig';

/**
 * Every character as a rig: colours and proportions follow the 2D art in src/render/draw.ts, so each
 * kind reads the same from above: amber survivor, ragged green infected, red-bandana Ash Crew.
 */

export const CLOTHES = [
  '#4b5563', '#5b4636', '#3f4f5e', '#6b3a3a', '#4a5a3a', '#5e5a4e', '#3b3b46', '#5f5070',
  '#2f4f4f', '#6e6046', '#4e3b52', '#556b5f', '#6d4c41', '#37474f', '#585858', '#7b5e57',
];
const SKIN = { walker: '#8d9c6f', runner: '#9fa36f', brute: '#71825c', spitter: '#a3a865', bloater: '#a9b48a', patient0: '#c9cbb6' };
const EYE = '#ff4a2e';

const wave = (a: ActorState, k = 1) => (reducedMotion ? 0 : Math.sin(a.wob * k));

/** Two legs that swing with the walk cycle; splayed when dead. */
function legs(r: number, hip: number, pants: string, shoes: string, stride: number, gap = 0.36, thick = 0.24): PartDef[] {
  const g = merge(limb(r * thick, hip, pants), box(r * 0.55, r * 0.22, r * 0.36, shoes, { at: [r * 0.12, -hip + r * 0.11, 0] }));
  const leg = (side: number): PartDef => ({
    geo: g, at: [0, hip, side * r * gap],
    pose: (a, o) => { if (a.dead) { o.rx = side * 0.2; return; } o.rz = Math.sin(a.step) * stride * side; },
  });
  return [leg(-1), leg(1)];
}

/** Arms from the shoulders. 'reach': zombie arms out in front, swaying. 'hold': both hands on a gun. */
function arms(sh: number, spread: number, rad: number, len: number, css: string, mode: 'reach' | 'hold' | 'hang', hand?: string): PartDef[] {
  const g = hand ? merge(limb(rad, len, css), ball(rad * 1.25, hand, { at: [0, -len, 0], seg: 6 })) : limb(rad, len, css);
  const arm = (side: number): PartDef => ({
    geo: g, at: [0, sh, side * spread],
    pose: (a, o) => {
      if (a.dead) { o.rx = side * 1.25; o.rz = 0.4; return; }
      if (mode === 'reach') { o.rz = 1.4 + wave(a) * 0.18 * side; o.ry = -side * 0.12; }
      else if (mode === 'hold') { o.rz = 1.3; o.ry = side * 0.42; }
      else o.rz = Math.sin(a.step) * -0.4 * side;
    },
  });
  return [arm(-1), arm(1)];
}

/** Gentle bob for the torso and head while walking; the 'lean' tips them forward. */
const bob = (lean: number) => (a: ActorState, o: Pose) => {
  if (a.dead) return;
  o.py = reducedMotion ? 0 : Math.abs(Math.sin(a.step)) * 0.8;
  o.rz = -lean;
};

// ---------- infected ----------

function zombie(kind: 'walker' | 'runner' | 'brute' | 'spitter'): RigDef {
  const r = KIND[kind].r, skin = SKIN[kind], brute = kind === 'brute', runner = kind === 'runner';
  const hip = r * 1.35, tw = r * (brute ? 1.7 : 1.3), th = r * 1.5, sh = hip + th * 0.9, headR = r * (brute ? 0.46 : 0.5);
  const lean = runner ? 0.35 : brute ? 0.2 : 0.12;
  const torso = merge(
    box(r * 0.8, th, tw, '#ffffff', { at: [0, th / 2, 0] }),
    // Torn patches and a blood stain
    box(r * 0.82, th * 0.28, tw * 0.3, '#6a6a6a', { at: [0.2, th * 0.3, -tw * 0.2] }),
  );
  const stain = box(r * 0.84, th * 0.22, tw * 0.28, '#5a1c18', { at: [0.3, th * 0.62, tw * 0.18] });
  const head = merge(
    ball(headR, skin, { at: [0, headR * 0.9, 0] }),
    ball(headR * 0.55, '#5f6a48', { at: [-headR * 0.3, headR * 1.3, -headR * 0.3], seg: 6 }),
    box(1.6, 1.6, 1.6, EYE, { at: [headR * 0.85, headR * 1.0, -headR * 0.38], glow: 1 }),
    box(1.6, 1.6, 1.6, EYE, { at: [headR * 0.85, headR * 1.0, headR * 0.38], glow: 1 }),
  );
  const parts: PartDef[] = [
    ...legs(r, hip, '#2b2a27', '#1e1d1a', runner ? 0.75 : 0.45, brute ? 0.42 : 0.36, brute ? 0.3 : 0.24),
    { geo: torso, at: [0, hip, 0], tint: true, pose: bob(lean) },
    { geo: stain, at: [0, hip, 0], pose: bob(lean) },
    { geo: head, at: [lean * th * 0.9, sh, 0], pose: bob(lean * 0.5) },
    ...arms(sh - 1, tw / 2 + r * 0.2, r * (brute ? 0.26 : 0.18), r * 1.35, skin, 'reach', skin),
  ];
  if (kind === 'spitter') {
    parts.push({
      geo: ball(headR * 0.75, '#cbd85a', { glow: 0.35 }), at: [headR * 0.9 + lean * th, sh + 1, 0],
      pose: (a, o) => { o.s = reducedMotion ? 1 : 1 + Math.sin(a.t * 6 + a.wob) * 0.14; },
    });
  }
  if (brute) parts.push({ geo: box(r * 0.84, th * 0.12, tw * 1.02, '#2a2622', { at: [0, th * 0.75, 0], rot: [0.6, 0, 0] }), at: [0, hip, 0], pose: bob(lean) });
  return { parts, tint: (a) => CLOTHES[a.tint % CLOTHES.length] };
}

function bloater(): RigDef {
  const r = KIND.bloater.r, skin = SKIN.bloater, hip = r * 0.75, cy = hip + r * 0.8;
  const body = merge(
    ball(r, skin, { seg: 10 }),
    ball(r * 0.6, '#7d8a5a', { at: [-r * 0.25, -r * 0.1, r * 0.35] }),
    ...([[-0.4, 0.5, -0.5, 0.26], [0.2, 0.7, 0.55, 0.22], [-0.6, 0.2, 0.3, 0.2], [0.35, 0.45, -0.6, 0.18], [0.6, 0.1, 0.2, 0.16], [-0.1, 0.9, 0, 0.15]] as const)
      .map(([x, y, z, s]) => ball(r * s, '#d8de6a', { at: [x * r, y * r, z * r], seg: 6, glow: 0.25 })),
  );
  const head = merge(ball(r * 0.36, '#8f9a70'), box(1.8, 1.8, 1.8, EYE, { at: [r * 0.32, r * 0.08, -r * 0.14], glow: 1 }), box(1.8, 1.8, 1.8, EYE, { at: [r * 0.32, r * 0.08, r * 0.14], glow: 1 }));
  return {
    parts: [
      ...legs(r, hip, '#3a3a30', '#1e1d1a', 0.3, 0.45, 0.28),
      { geo: body, at: [0, cy, 0], pose: (a, o) => { o.s = reducedMotion || a.dead ? 1 : 1 + Math.sin(a.t * 5 + a.wob) * 0.06; } },
      { geo: head, at: [r * 0.78, cy + r * 0.35, 0] },
      ...arms(cy + r * 0.2, r * 0.95, r * 0.2, r * 0.8, skin, 'reach'),
    ],
  };
}

// ---------- Ash Crew ----------

function human(kind: 'scav' | 'torch' | 'kane' | 'vex'): RigDef {
  const r = KIND[kind].r, kane = kind === 'kane', vex = kind === 'vex', torch = kind === 'torch';
  const coat = kane ? '#2b2c36' : vex ? '#6a2620' : '#3d3431';
  const hip = r * 1.4, th = r * 1.5, tw = r * 1.3, sh = hip + th * 0.9, headR = r * 0.52;
  const torsoBits = [box(r * 0.8, th, tw, coat, { at: [0, th / 2, 0] })];
  if (kane || vex) {
    // Long coat flaring out below the waist, with a trim stripe
    torsoBits.push(tube(r * 0.62, r * 0.85, hip * 0.9, vex ? '#4a1a16' : '#1e2029', { at: [-r * 0.05, -hip * 0.4, 0], seg: 8 }));
    torsoBits.push(box(r * 0.84, 2.5, tw * 1.02, kane ? '#ffb547' : '#ff7a3c', { at: [0, th * 0.92, 0], glow: 0.3 }));
  } else torsoBits.push(box(r * 0.86, th * 0.7, tw * 0.75, '#28221f', { at: [0, th * 0.5, 0] })); // vest
  if (vex) torsoBits.push(tube(r * 0.32, r * 0.32, th * 0.9, '#8a6a2a', { at: [-r * 0.65, th * 0.55, 0] }), tube(r * 0.1, r * 0.1, th * 0.95, '#c99a3a', { at: [-r * 0.75, th * 0.55, -r * 0.2] }));
  const head = merge(
    ball(headR, kane ? '#ffb547' : '#d1453b', { at: [0, headR * 0.9, 0] }), // bandana
    box(headR * 0.7, headR * 1.1, headR * 1.2, '#26282c', { at: [headR * 0.65, headR * 0.75, 0] }), // gas mask
    ball(headR * 0.2, vex ? '#ff9a5a' : '#7f9a9a', { at: [headR * 1.0, headR * 1.0, -headR * 0.32], seg: 5, glow: vex ? 0.8 : 0.3 }),
    ball(headR * 0.2, vex ? '#ff9a5a' : '#7f9a9a', { at: [headR * 1.0, headR * 1.0, headR * 0.32], seg: 5, glow: vex ? 0.8 : 0.3 }),
    tube(headR * 0.3, headR * 0.36, headR * 0.5, '#3a3d42', { at: [headR * 1.15, headR * 0.45, 0], rot: [0, 0, Math.PI / 2], seg: 6 }), // filter
  );
  const gunLen = kane ? 26 : vex ? 18 : 20;
  const gun = torch
    ? merge(tube(2.2, 2.6, 8, '#3f6b4a', { at: [14, 0, 2], rot: [0, 0, 0.3] }), ball(3, '#ffb347', { at: [15, 5.5, 2], glow: 1, seg: 6 }), ball(1.6, '#fff1b8', { at: [15, 6.5, 2], glow: 1, seg: 5 }))
    : merge(box(gunLen, vex ? 4.5 : 3.4, vex ? 5 : 3, '#121317', { at: [4 + gunLen / 2, 0, 0] }), box(8, 4, 3.4, '#3a2a1e', { at: [2, -1, 0] }), box(3, 6, 2.6, '#1a1b1f', { at: [10, -4, 0] }));
  return {
    parts: [
      ...legs(r, hip, '#1d1c1e', '#151515', 0.45),
      { geo: merge(...torsoBits), at: [0, hip, 0], pose: bob(0.04) },
      { geo: head, at: [0, sh, 0], pose: bob(0) },
      ...arms(sh - 1, tw / 2 + r * 0.18, r * 0.2, r * 1.3, coat, 'hold', '#c08a64'),
      { geo: gun, at: [0, sh - r * 0.9, 0], pose: (a, o) => { if (a.dead) { o.py = -sh + 3; o.pz = r * 1.6; } } },
    ],
  };
}

// ---------- bosses ----------

function abomination(): RigDef {
  const r = KIND.abomination.r, c = '#5d6b48', hip = r * 0.85, cy = hip + r * 0.85;
  const body = merge(
    ball(r, c, { seg: 12 }),
    ...([[-0.45, 0.6, -0.4, 0.24], [-0.2, 0.35, 0.6, 0.2], [-0.6, 0.15, 0.2, 0.18], [0.05, 0.85, -0.25, 0.14], [-0.3, 0.8, 0.3, 0.16]] as const)
      .map(([x, y, z, s]) => ball(r * s, '#8a9c50', { at: [x * r, y * r, z * r], seg: 7, glow: 0.2 })),
  );
  const head = merge(ball(r * 0.45, '#323b2b', { seg: 8 }), box(4, 3, 3, '#ff5a3c', { at: [r * 0.4, r * 0.08, -r * 0.18], glow: 1 }), box(4, 3, 3, '#ff5a3c', { at: [r * 0.4, r * 0.08, r * 0.18], glow: 1 }), box(6, 5, 7, '#1c1f17', { at: [r * 0.38, -r * 0.15, 0] }));
  return {
    parts: [
      ...legs(r, hip, '#2c3324', '#1c1f17', 0.3, 0.45, 0.3),
      { geo: body, at: [0, cy, 0], pose: (a, o) => { o.s = reducedMotion || a.dead ? 1 : 1 + Math.sin(a.t * 4 + a.wob) * 0.04; } },
      { geo: head, at: [r * 0.75, cy + r * 0.25, 0] },
      ...arms(cy + r * 0.3, r * 0.9, r * 0.24, r * 1.45, c, 'reach', '#4a5539'),
    ],
  };
}

function patient0(): RigDef {
  const r = KIND.patient0.r, skin = SKIN.patient0, hip = r * 1.4, th = r * 1.55, tw = r * 1.15, sh = hip + th * 0.92, headR = r * 0.46;
  const gown = merge(
    tube(tw * 0.48, tw * 0.62, th * 1.4, '#9fb8c8', { at: [0, th * 0.4, 0], seg: 8 }),
    box(r * 0.2, 2.5, tw * 1.1, '#7f98a8', { at: [0, th * 0.35, 0] }),
  );
  const veins = merge(
    box(1.4, th * 0.6, 1.4, '#aaf05a', { at: [tw * 0.5, th * 0.6, -tw * 0.2], rot: [0.5, 0, 0], glow: 1 }),
    box(1.4, th * 0.5, 1.4, '#aaf05a', { at: [tw * 0.52, th * 0.35, tw * 0.22], rot: [-0.6, 0, 0], glow: 1 }),
    box(1.4, th * 0.5, 1.4, '#aaf05a', { at: [-tw * 0.5, th * 0.6, 0], rot: [0.3, 0, 0], glow: 1 }),
  );
  const head = merge(ball(headR, skin, { at: [0, headR * 0.9, 0] }), ball(headR * 0.5, '#7c8270', { at: [-headR * 0.3, headR * 1.3, -headR * 0.2], seg: 6 }), box(2.6, 2.6, 2.6, '#c8ff6a', { at: [headR * 0.85, headR, -headR * 0.38], glow: 1 }), box(2.6, 2.6, 2.6, '#c8ff6a', { at: [headR * 0.85, headR, headR * 0.38], glow: 1 }));
  return {
    parts: [
      ...legs(r, hip, skin, '#2a2a28', 0.5, 0.3, 0.2),
      { geo: gown, at: [0, hip, 0], pose: bob(0.1) },
      { geo: veins, at: [0, hip, 0], pose: (a, o) => { bob(0.1)(a, o); o.s = 1 + a.phase * 0.04; } },
      { geo: head, at: [r * 0.1, sh, 0], pose: bob(0.05) },
      ...arms(sh - 1, tw / 2 + r * 0.15, r * 0.18, r * 1.5, skin, 'reach', skin),
    ],
  };
}

function matriarch(): RigDef {
  const r = KIND.matriarch.r, hip = r * 0.8, cy = hip + r * 0.85;
  const body = merge(
    ball(r, '#ffffff', { seg: 12 }),
    ...[-2, -1, 0, 1, 2].map((k) => tube(0.5, r * 0.12, r * 0.3, '#d9cfb8', { at: [-r * 0.35, r * 0.85, k * r * 0.22], rot: [0, 0, 0.4], seg: 4 })),
  );
  const sacs = merge(...([[-0.95, 0.2, -0.35, 0.25], [-1.0, 0.0, 0.25, 0.22], [-0.75, 0.45, 0.55, 0.2], [-0.7, 0.5, -0.65, 0.18]] as const)
    .map(([x, y, z, s]) => ball(r * s, '#c9b46a', { at: [x * r, y * r, z * r], seg: 7, glow: 0.35 })));
  const head = merge(ball(r * 0.42, '#2c2230', { seg: 8 }), box(4, 3, 3, '#ff5a3c', { at: [r * 0.38, r * 0.1, -r * 0.16], glow: 1 }), box(4, 3, 3, '#ff5a3c', { at: [r * 0.38, r * 0.1, r * 0.16], glow: 1 }), box(3, 3, 3, '#ff5a3c', { at: [r * 0.42, r * 0.22, 0], glow: 1 }));
  const limbC = '#6b5a74';
  const arm = (side: number, up: boolean): PartDef => ({
    geo: merge(limb(r * (up ? 0.16 : 0.22), r * (up ? 1.1 : 1.5), limbC), ball(r * 0.24, '#3a2e40', { at: [0, -r * (up ? 1.1 : 1.5), 0], seg: 6 })),
    at: [up ? -r * 0.2 : r * 0.1, cy + r * (up ? 0.6 : 0.3), side * r * (up ? 0.8 : 0.9)],
    tint: true,
    pose: (a, o) => {
      if (a.dead) { o.rx = side * 1.3; return; }
      const sw = reducedMotion ? 0 : Math.sin(a.wob * 0.7) * 0.2;
      if (up) { o.rz = 2.3 + sw; o.rx = side * 0.6; } else { o.rz = 1.4 + sw * side; o.ry = -side * 0.15; }
    },
  });
  return {
    parts: [
      ...legs(r, hip, '#3a2e40', '#241c28', 0.3, 0.45, 0.3),
      { geo: body, at: [0, cy, 0], tint: true },
      { geo: sacs, at: [0, cy, 0], pose: (a, o) => { o.s = reducedMotion || a.dead ? 1 : 1 + Math.sin(a.t * (a.phase ? 7 : 4) + a.wob) * 0.08; } },
      { geo: head, at: [r * 0.8, cy + r * 0.3, 0] },
      arm(-1, false), arm(1, false), arm(-1, true), arm(1, true),
    ],
    tint: (a) => (a.phase > 0 ? '#9a4a50' : '#6a5a74'),
  };
}

// ---------- the survivor ----------

/** Muzzle distance in front of the chest, per weapon (matches gunLength in draw.ts). */
function playerRig(): RigDef {
  const r = PLAYER.radius, hip = r * 1.4, th = r * 1.5, tw = r * 1.3, sh = hip + th * 0.9, headR = r * 0.52, gy = sh - r * 0.85;
  const torso = merge(
    box(r * 0.85, th, tw, '#d99a3f', { at: [0, th / 2, 0] }),
    box(r * 0.88, th * 0.85, tw * 0.3, '#b77d2c', { at: [0, th * 0.5, 0] }),
    box(r * 0.9, 2, tw * 1.02, '#5a3e22', { at: [0, 1, 0] }), // belt
  );
  const head = merge(
    ball(headR, '#d6a77c', { at: [0, headR * 0.9, 0] }),
    ball(headR * 1.04, '#2d2118', { at: [-headR * 0.18, headR * 1.05, 0], sy: 0.85 }), // hair
    tube(headR * 1.06, headR * 1.06, 1.8, '#5fe3d0', { at: [-headR * 0.05, headR * 1.15, 0], seg: 10, glow: 0.35 }), // headband
  );
  const pack = box(r * 0.55, th * 0.8, tw * 0.8, '#3e4a30', { at: [-r * 0.65, th * 0.55, 0] });
  const tank = merge(tube(r * 0.32, r * 0.32, th * 0.95, '#c0392b', { at: [-r * 0.7, th * 0.55, -r * 0.25] }), tube(r * 0.32, r * 0.32, th * 0.95, '#c0392b', { at: [-r * 0.7, th * 0.55, r * 0.25] }));
  const wpn = (w: string) => (a: ActorState) => !a.dead && (a.swing ?? 0) <= 0 && a.weapon === w;
  const pistol = (gold: boolean, triple: boolean) => {
    const bits = [box(16, 3.6, 3.2, '#2a2c31', { at: [13, 0, 0] }), box(13, 1.2, 3.3, gold ? '#ffb547' : '#9aa0aa', { at: [14, 1.6, 0], glow: gold ? 0.4 : 0 }), box(4, 6, 3, '#1c1d21', { at: [7, -3, 0] })];
    if (triple) bits.push(box(12, 2.4, 2.4, '#2a2c31', { at: [15, 0, -3.2] }), box(12, 2.4, 2.4, '#2a2c31', { at: [15, 0, 3.2] }));
    return merge(...bits);
  };
  const lv = (a: ActorState) => a.power ?? 0;
  const guns: PartDef[] = [
    { geo: pistol(false, false), at: [0, gy, 0], when: (a) => wpn('pistol')(a) && lv(a) < 3 && FIREPOWER.levels[lv(a)].shots === 1 },
    { geo: pistol(true, false), at: [0, gy, 0], when: (a) => wpn('pistol')(a) && lv(a) >= 3 && FIREPOWER.levels[lv(a)].shots === 1 },
    { geo: pistol(true, true), at: [0, gy, 0], when: (a) => wpn('pistol')(a) && FIREPOWER.levels[lv(a)].shots > 1 },
    { geo: merge(box(10, 5, 4, '#5a3a22', { at: [5, -1, 0] }), box(22, 2.6, 2.6, '#25272c', { at: [21, 0.6, -1.5] }), box(22, 2.6, 2.6, '#25272c', { at: [21, 0.6, 1.5] }), box(6, 4, 6, '#6b4a2e', { at: [19, -1.5, 0] })), at: [0, gy, 0], when: wpn('shotgun') },
    { geo: merge(box(18, 5, 4, '#1f2125', { at: [14, 0, 0] }), box(4, 7, 3, '#3a3d44', { at: [14, -5, 0] }), box(12, 1.2, 4.1, '#9aa0aa', { at: [15, 2.5, 0] })), at: [0, gy, 0], when: wpn('smg') },
    { geo: merge(box(18, 5, 5, '#3a3d44', { at: [13, 0, 0] }), tube(2.2, 2.2, 5, '#7b6a5a', { at: [24, 0, 0], rot: [0, 0, Math.PI / 2], seg: 6 }), ball(1.4, '#ffb347', { at: [27, 1, 0], glow: 1, seg: 5 })), at: [0, gy, 0], when: wpn('flamer') },
    { geo: merge(tube(4.2, 4.2, 22, '#4a5530', { at: [15, 0, 0], rot: [0, 0, Math.PI / 2], seg: 8 }), tube(4.6, 4.6, 4, '#2d3320', { at: [26, 0, 0], rot: [0, 0, Math.PI / 2], seg: 8 }), box(3, 9, 9, '#6a7a40', { at: [9, 0, 0] })), at: [0, gy, 0], when: wpn('launcher') },
    {
      // Bat swing: a pale club sweeping across the front
      geo: tube(1.3, 2, 26, '#d8cdb4', { at: [0, 13, 0], seg: 5 }), at: [4, gy, 0],
      when: (a) => !a.dead && (a.swing ?? 0) > 0,
      pose: (a, o) => { const k = 1 - (a.swing ?? 0) / 0.18; o.rz = -Math.PI / 2; o.ry = 1.3 - k * 2.6; },
    },
  ];
  return {
    parts: [
      ...legs(r, hip, '#3a3430', '#1f1a16', 0.5),
      { geo: torso, at: [0, hip, 0], pose: bob(0.03) },
      { geo: pack, at: [0, hip, 0], pose: bob(0.03), when: (a) => a.weapon !== 'flamer' },
      { geo: tank, at: [0, hip, 0], pose: bob(0.03), when: (a) => a.weapon === 'flamer' },
      { geo: head, at: [0, sh, 0], pose: bob(0) },
      ...arms(sh - 1, tw / 2 + r * 0.18, r * 0.19, r * 1.25, '#b8762e', 'hold', '#d6a77c'),
      ...guns,
    ],
  };
}

export type RigId = EnemyKind | 'player';
const cache = new Map<RigId, RigDef>();
export function rigFor(id: RigId): RigDef {
  let d = cache.get(id);
  if (d) return d;
  switch (id) {
    case 'player': d = playerRig(); break;
    case 'walker': case 'runner': case 'brute': case 'spitter': d = zombie(id); break;
    case 'bloater': d = bloater(); break;
    case 'scav': case 'torch': case 'kane': case 'vex': d = human(id); break;
    case 'abomination': d = abomination(); break;
    case 'patient0': d = patient0(); break;
    case 'matriarch': d = matriarch(); break;
  }
  cache.set(id, d);
  return d;
}

/** How tall each rig stands, in px (for the reticle, popups and lie-down offset). */
export const heightOf = (id: RigId) => {
  const r = id === 'player' ? PLAYER.radius : KIND[id].r;
  return id === 'abomination' || id === 'matriarch' || id === 'bloater' ? r * 2.8 : r * 4;
};
