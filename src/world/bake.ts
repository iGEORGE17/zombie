import { CELL, MH, MW, T, Tile } from '../config';
import { type RNG, range, rangeInt } from '../core/rng';
import type { Theme } from '../stages';
import type { City } from './city';
import { isRoad } from './world';

/** A static light baked into the level: street lamps and burning wrecks. */
export interface LevelLight { x: number; y: number; r: number; rgb: string; kind: 'lamp' | 'fire'; seed: number; broken?: boolean }

export interface Layers {
  /** Full-map ground/roof art, drawn once. */
  ground: HTMLCanvasElement;
  /** 1 px per tile minimap base. */
  mini: HTMLCanvasElement;
  lights: LevelLight[];
}

type Ctx = CanvasRenderingContext2D;

/**
 * Pre-render the static city in the stage's theme.
 * Uses `r` after buildCity, so the art is seed-stable and never changes the city layout.
 */
export function bake(city: City, r: RNG, theme: Theme, goal: { i: number; j: number }): Layers {
  const { grid, roofs, trees } = city;
  const ground = document.createElement('canvas');
  ground.width = MW * T;
  ground.height = MH * T;
  const g = ground.getContext('2d')!;
  const lights: LevelLight[] = [];
  const tile = (x: number, y: number) => (x < 0 || y < 0 || x >= MW || y >= MH ? Tile.Wall : grid[y * MW + x]);

  g.fillStyle = theme.ground;
  g.fillRect(0, 0, ground.width, ground.height);

  // Asphalt: big soft patches of lighter/darker tar so roads aren't flat
  for (let k = 0; k < 260; k++) {
    const x = range(r, 0, MW * T), y = range(r, 0, MH * T), rad = range(r, 20, 70);
    g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.018)' : 'rgba(0,0,0,.08)';
    g.beginPath(); g.ellipse(x, y, rad, rad * range(r, 0.4, 0.9), range(r, 0, 3), 0, 7); g.fill();
  }

  // Sidewalks around every block (drawn first; block tiles paint over the inside)
  for (let j = 0; j * CELL + 2 < MH - 1; j++)
    for (let i = 0; i * CELL + 2 < MW - 1; i++) {
      const x0 = (i * CELL + 2) * T, y0 = (j * CELL + 2) * T;
      const w = (Math.min(i * CELL + 8, MW - 2) - (i * CELL + 2) + 1) * T, h = (Math.min(j * CELL + 8, MH - 2) - (j * CELL + 2) + 1) * T;
      g.fillStyle = theme.sidewalk; g.fillRect(x0 - 9, y0 - 9, w + 18, h + 18);
      g.strokeStyle = theme.curb; g.lineWidth = 2; g.strokeRect(x0 - 9, y0 - 9, w + 18, h + 18);
      // Paving joints
      g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 1;
      for (let s = x0 + 16; s < x0 + w; s += 32) { seg(g, s, y0 - 9, s, y0); seg(g, s, y0 + h, s, y0 + h + 9); }
      for (let s = y0 + 16; s < y0 + h; s += 32) { seg(g, x0 - 9, s, x0, s); seg(g, x0 + w, s, x0 + w + 9, s); }
    }

  for (let y = 0; y < MH; y++)
    for (let x = 0; x < MW; x++) {
      const t = grid[y * MW + x], px = x * T, py = y * T;
      if (t === Tile.Wall) {
        g.fillStyle = theme.wall[0]; g.fillRect(px, py, T, T);
        g.strokeStyle = theme.wall[1]; g.lineWidth = 3;
        g.beginPath(); g.moveTo(px, py + T); g.lineTo(px + T, py); g.stroke();
        continue;
      }
      if (t === Tile.Park || t === Tile.Tree) {
        g.fillStyle = theme.park[0]; g.fillRect(px, py, T, T);
        for (let k = 0; k < 7; k++) {
          g.fillStyle = r() < 0.5 ? theme.park[1] : 'rgba(0,0,0,.12)';
          g.fillRect(px + r() * T, py + r() * T, 2, range(r, 2, 4));
        }
        continue;
      }
      if (t === Tile.Compound) {
        g.fillStyle = theme.compoundFloor[0]; g.fillRect(px, py, T, T);
        g.strokeStyle = theme.compoundFloor[1]; g.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);
        continue;
      }
      if (!isRoad(x, y)) {
        // Alley or courtyard floor inside a block
        g.fillStyle = theme.block[0]; g.fillRect(px, py, T, T);
        g.strokeStyle = theme.block[1]; g.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);
      } else {
        g.fillStyle = theme.roadSpeck;
        for (let k = 0; k < 6; k++) g.fillRect(px + r() * T, py + r() * T, 1.5, 1.5);
      }
    }

  // Lane markings
  g.strokeStyle = theme.lane; g.lineWidth = 2; g.setLineDash([12, 14]);
  for (let i = 0; i * CELL < MW; i++) {
    const x = (i * CELL + 1) * T;
    if (x <= T) continue;
    g.beginPath(); g.moveTo(x, T); g.lineTo(x, (MH - 1) * T); g.stroke();
  }
  for (let j = 0; j * CELL < MH; j++) {
    const y = (j * CELL + 1) * T;
    if (y <= T) continue;
    g.beginPath(); g.moveTo(T, y); g.lineTo((MW - 1) * T, y); g.stroke();
  }
  g.setLineDash([]);

  // Crosswalk stripes on some intersection approaches
  for (let j = 1; j * CELL < MH - 1; j++)
    for (let i = 1; i * CELL < MW - 1; i++) {
      const cx = i * CELL * T, cy = j * CELL * T;
      if (r() < 0.55) {
        g.fillStyle = theme.crosswalk;
        for (let s = 0; s < 6; s++) {
          g.fillRect(cx + 2 * T + 3, cy + 5 + s * 9.5, 12, 5); // east approach
          g.fillRect(cx + 5 + s * 9.5, cy + 2 * T + 3, 5, 12); // south approach
        }
      }
    }

  // Road wear: cracks, oil stains, puddles, manholes, litter
  const roadPoint = () => {
    for (let k = 0; k < 12; k++) {
      const x = rangeInt(r, 1, MW - 2), y = rangeInt(r, 1, MH - 2);
      if (tile(x, y) === Tile.Ground && isRoad(x, y)) return { x: (x + r()) * T, y: (y + r()) * T };
    }
    return null;
  };
  g.lineCap = 'round';
  for (let k = 0; k < 140; k++) {
    const p = roadPoint();
    if (!p) continue;
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = range(r, 0.8, 1.6);
    g.beginPath(); g.moveTo(p.x, p.y);
    let a = range(r, 0, 6.28), x = p.x, y = p.y;
    for (let s = 0; s < 5; s++) { a += range(r, -0.8, 0.8); x += Math.cos(a) * range(r, 5, 12); y += Math.sin(a) * range(r, 5, 12); g.lineTo(x, y); }
    g.stroke();
  }
  for (let k = 0; k < 70; k++) {
    const p = roadPoint();
    if (!p) continue;
    g.fillStyle = 'rgba(0,0,0,.22)';
    g.beginPath(); g.ellipse(p.x, p.y, range(r, 6, 16), range(r, 4, 9), range(r, 0, 3), 0, 7); g.fill();
  }
  for (let k = 0; k < 45; k++) {
    const p = roadPoint();
    if (!p) continue;
    const rx = range(r, 10, 26), ry = rx * range(r, 0.45, 0.8), rot = range(r, 0, 3);
    g.fillStyle = theme.puddle;
    g.beginPath(); g.ellipse(p.x, p.y, rx, ry, rot, 0, 7); g.fill();
    g.strokeStyle = 'rgba(190,210,235,.12)'; g.lineWidth = 1.2;
    g.beginPath(); g.ellipse(p.x - 2, p.y - 2, rx * 0.7, ry * 0.6, rot, 3.6, 5.4); g.stroke();
  }
  for (let k = 0; k < 24; k++) {
    const p = roadPoint();
    if (!p) continue;
    g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.arc(p.x, p.y, 8, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x, p.y, 6, 0, 7); g.stroke();
  }
  for (let k = 0; k < 260; k++) {
    const p = roadPoint();
    if (!p) continue;
    g.save(); g.translate(p.x, p.y); g.rotate(range(r, 0, 3));
    g.fillStyle = r() < 0.6 ? 'rgba(210,205,190,.2)' : r() < 0.5 ? 'rgba(120,90,60,.35)' : 'rgba(80,90,100,.35)';
    g.fillRect(-range(r, 1, 4), -1.5, range(r, 2, 8), range(r, 1.5, 4));
    g.restore();
  }

  // Wrecked cars (decoration only, not solid); some still burning
  for (let k = 0; k < 30; k++) {
    const x = rangeInt(r, 1, MW - 2), y = rangeInt(r, 1, MH - 2);
    if (tile(x, y) !== Tile.Ground || !isRoad(x, y)) continue;
    const cx = x * T + T / 2, cy = y * T + T / 2, tilt = range(r, -0.6, 0.6) + (r() < 0.5 ? Math.PI / 2 : 0);
    const burning = r() < 0.22;
    drawCar(g, cx, cy, tilt, burning ? '#1b1715' : theme.cars[k % theme.cars.length], burning);
    if (burning) lights.push({ x: cx, y: cy, r: 150, rgb: '255,130,50', kind: 'fire', seed: r() * 100 });
  }

  // Street lamps on block corners, leaning out over the road
  for (let j = 0; j * CELL + 2 < MH - 1; j++)
    for (let i = 0; i * CELL + 2 < MW - 1; i++) {
      if (i === goal.i && j === goal.j) continue;
      const x0 = (i * CELL + 2) * T, y0 = (j * CELL + 2) * T, x1 = (Math.min(i * CELL + 8, MW - 2) + 1) * T, y1 = (Math.min(j * CELL + 8, MH - 2) + 1) * T;
      const corners: [number, number, number, number][] = [[x0 - 5, y0 - 5, -1, -1], [x1 + 5, y0 - 5, 1, -1], [x0 - 5, y1 + 5, -1, 1], [x1 + 5, y1 + 5, 1, 1]];
      for (const [lx, ly, sx, sy] of corners) {
        if (r() > 0.32) continue;
        if (lx < 2 * T || ly < 2 * T || lx > (MW - 2) * T || ly > (MH - 2) * T) continue;
        const hx = lx + sx * 14, hy = ly + sy * 14;
        g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(lx + 3, ly + 3, 4, 0, 7); g.fill();
        g.strokeStyle = '#3c3f47'; g.lineWidth = 3; seg(g, lx, ly, hx, hy);
        g.fillStyle = '#4a4e58'; g.beginPath(); g.arc(lx, ly, 3.5, 0, 7); g.fill();
        g.fillStyle = '#5a5e68'; g.beginPath(); g.ellipse(hx, hy, 6, 4, Math.atan2(sy, sx), 0, 7); g.fill();
        g.fillStyle = '#f3e3b5'; g.beginPath(); g.arc(hx, hy, 2.6, 0, 7); g.fill();
        lights.push({ x: hx, y: hy, r: 170, rgb: '255,214,150', kind: 'lamp', seed: r() * 100, broken: r() < 0.18 });
      }
    }

  // Shadows: a hard contact shadow plus a soft long one
  for (const [ox, a] of [[12, 0.22], [6, 0.38]] as const) {
    g.fillStyle = `rgba(0,0,0,${a})`;
    for (const o of roofs) g.fillRect(o.x * T + ox, o.y * T + ox, o.w * T, o.h * T);
  }
  for (const [x, y] of trees) {
    g.fillStyle = 'rgba(0,0,0,.4)';
    if (theme.props === 'trees') { g.beginPath(); g.arc(x * T + T / 2 + 6, y * T + T / 2 + 6, 16, 0, 7); g.fill(); }
    else g.fillRect(x * T + 6, y * T + 6, T - 4, T - 4);
  }

  // Roofs: parapet, panels, AC units, skylights, water tanks
  const { hue, sat, acSat, base } = theme.roof;
  for (const o of roofs) {
    const px = o.x * T, py = o.y * T, w = o.w * T, h = o.h * T, l = base + o.s * 7;
    g.fillStyle = `hsl(${hue} ${sat}% ${l + 6}%)`; g.fillRect(px, py, w, h);
    g.fillStyle = `hsl(${hue} ${sat}% ${l}%)`; g.fillRect(px + 4, py + 4, w - 8, h - 8);
    g.strokeStyle = `hsl(${hue} ${sat}% ${l + 10}%)`; g.lineWidth = 1; g.strokeRect(px + 0.5, py + 0.5, w - 1, h - 1);
    // Tar seams
    g.strokeStyle = `hsl(${hue} ${sat}% ${l - 3}%)`; g.lineWidth = 1;
    if (w > h) for (let s = px + 40; s < px + w - 8; s += 40) seg(g, s, py + 4, s, py + h - 4);
    else for (let s = py + 40; s < py + h - 8; s += 40) seg(g, px + 4, s, px + w - 4, s);
    for (const [ax, ay, as] of o.ac) {
      const s = Math.min(w, h) * as, x = px + ax * w, y = py + ay * h;
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x + 3, y + 3, s, s);
      g.fillStyle = `hsl(${hue} ${acSat}% ${l + 12}%)`; g.fillRect(x, y, s, s);
      g.strokeStyle = `hsl(${hue} ${acSat}% ${l + 3}%)`; g.lineWidth = 1.5;
      g.beginPath(); g.arc(x + s / 2, y + s / 2, s * 0.32, 0, 7); g.stroke();
    }
    if (w >= 3 * T && h >= 3 * T && r() < 0.5) {
      const sx = px + range(r, 0.2, 0.6) * w, sy = py + range(r, 0.2, 0.6) * h;
      g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(sx + 3, sy + 3, 22, 14);
      g.fillStyle = '#5d6b78'; g.fillRect(sx, sy, 22, 14);
      g.fillStyle = 'rgba(200,220,240,.18)'; g.fillRect(sx + 2, sy + 2, 8, 10);
    }
    if (w >= 2 * T && h >= 2 * T && r() < 0.3) {
      const tx = px + range(r, 0.25, 0.75) * w, ty = py + range(r, 0.25, 0.75) * h;
      g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(tx + 5, ty + 5, 12, 0, 7); g.fill();
      g.fillStyle = `hsl(${hue} ${acSat}% ${l + 14}%)`; g.beginPath(); g.arc(tx, ty, 12, 0, 7); g.fill();
      g.strokeStyle = `hsl(${hue} ${acSat}% ${l + 4}%)`; g.lineWidth = 2; g.beginPath(); g.arc(tx, ty, 8, 0, 7); g.stroke();
    }
  }
  for (const [x, y] of trees) theme.props === 'trees' ? drawTree(g, x, y, r) : drawCrates(g, x, y);

  const lx = (goal.i * CELL + 2) * T, ly = (goal.j * CELL + 2) * T, ls = 7 * T;
  if (theme.compound === 'lab') drawLab(g, lx, ly, ls);
  else drawTower(g, lx, ly, ls);
  // Floodlights on the compound corners
  for (const [fx, fy] of [[lx + 20, ly + 20], [lx + ls - 20, ly + 20], [lx + 20, ly + ls - 20], [lx + ls - 20, ly + ls - 20]])
    lights.push({ x: fx, y: fy, r: 130, rgb: theme.goalRgb, kind: 'lamp', seed: r() * 100 });

  // Minimap base
  const mini = document.createElement('canvas');
  mini.width = MW; mini.height = MH;
  const m = mini.getContext('2d')!;
  const img = m.createImageData(MW, MH);
  const c = theme.mini;
  const col: Record<number, [number, number, number]> = {
    [Tile.Ground]: c.ground, [Tile.Building]: c.building, [Tile.Park]: c.park,
    [Tile.Tree]: c.prop, [Tile.Wall]: c.wall, [Tile.Compound]: c.compound,
  };
  for (let i = 0; i < MW * MH; i++) {
    const t = grid[i], x = i % MW, y = (i / MW) | 0;
    const px = t === Tile.Ground && isRoad(x, y) ? c.road : col[t];
    img.data.set([...px, 255], i * 4);
  }
  m.putImageData(img, 0, 0);

  return { ground, mini, lights };
}

function seg(g: Ctx, x0: number, y0: number, x1: number, y1: number) {
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
}

/** Top-down car: body, windscreen, roof, rear window. Burnt ones are black shells with scorch marks. */
function drawCar(g: Ctx, x: number, y: number, rot: number, color: string, burnt: boolean) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = 'rgba(0,0,0,.4)'; rrect(g, -14, -6, 32, 16, 4); g.fill();
  if (burnt) {
    g.fillStyle = 'rgba(0,0,0,.45)'; g.beginPath(); g.ellipse(0, 0, 26, 18, 0, 0, 7); g.fill();
  }
  g.fillStyle = color; rrect(g, -16, -8, 32, 16, 4); g.fill();
  g.fillStyle = burnt ? '#2a211c' : 'rgba(255,255,255,.08)'; rrect(g, -15, -7, 30, 5, 2); g.fill();
  g.fillStyle = burnt ? '#0d0b0a' : '#1a2230'; g.fillRect(4, -6, 5, 12); // windscreen
  g.fillStyle = burnt ? '#120f0d' : 'rgba(0,0,0,.25)'; g.fillRect(-7, -6, 11, 12); // roof
  g.fillStyle = burnt ? '#0d0b0a' : '#1a2230'; g.fillRect(-11, -6, 3, 12); // rear window
  if (!burnt) { g.fillStyle = '#e6dcae'; g.fillRect(14, -6, 2, 3); g.fillRect(14, 3, 2, 3); }
  g.restore();
}

function rrect(g: Ctx, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function drawTree(g: Ctx, x: number, y: number, r: RNG) {
  const cx = x * T + T / 2, cy = y * T + T / 2;
  g.fillStyle = '#1d3322'; g.beginPath(); g.arc(cx, cy, 16, 0, 7); g.fill();
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26 + r(), d = 8;
    g.fillStyle = k % 2 ? '#26422b' : '#21392a';
    g.beginPath(); g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 8, 0, 7); g.fill();
  }
  g.fillStyle = '#30553a'; g.beginPath(); g.arc(cx - 4, cy - 4, 8, 0, 7); g.fill();
  g.fillStyle = 'rgba(160,220,150,.12)'; g.beginPath(); g.arc(cx - 6, cy - 6, 4, 0, 7); g.fill();
}

/** Stacked shipping crates for industrial yards. */
function drawCrates(g: Ctx, x: number, y: number) {
  const px = x * T, py = y * T;
  g.fillStyle = '#463826'; g.fillRect(px + 2, py + 2, T - 4, T - 4);
  g.strokeStyle = '#5c4a32'; g.lineWidth = 2; g.strokeRect(px + 4, py + 4, T - 8, T - 8);
  g.beginPath(); g.moveTo(px + 4, py + 4); g.lineTo(px + T - 4, py + T - 4); g.stroke();
  g.fillStyle = '#54432d'; g.fillRect(px + 9, py + 9, 12, 12);
  g.fillStyle = 'rgba(255,230,190,.08)'; g.fillRect(px + 2, py + 2, T - 4, 3);
}

/** Stage 1 lab: hazard-striped yard with a serum cross. */
function drawLab(g: Ctx, lx: number, ly: number, ls: number) {
  g.save(); g.beginPath(); g.rect(lx, ly, ls, ls); g.clip(); g.lineWidth = 8;
  for (let k = -ls; k < ls * 2; k += 22) {
    g.strokeStyle = '#4a3d1a'; g.beginPath(); g.moveTo(lx + k, ly); g.lineTo(lx + k - ls, ly + ls); g.stroke();
  }
  g.restore();
  g.fillStyle = '#22302f'; g.fillRect(lx + 12, ly + 12, ls - 24, ls - 24);
  g.strokeStyle = '#5fe3d0'; g.globalAlpha = 0.4; g.lineWidth = 3;
  g.beginPath(); g.arc(lx + ls / 2, ly + ls / 2, 52, 0, 7); g.stroke();
  g.lineWidth = 10; g.beginPath();
  g.moveTo(lx + ls / 2 - 22, ly + ls / 2); g.lineTo(lx + ls / 2 + 22, ly + ls / 2);
  g.moveTo(lx + ls / 2, ly + ls / 2 - 22); g.lineTo(lx + ls / 2, ly + ls / 2 + 22);
  g.stroke(); g.globalAlpha = 1;
}

/** Stage 2 radio tower: concrete pad, lattice mast seen from above, guy wires, red beacon. */
function drawTower(g: Ctx, lx: number, ly: number, ls: number) {
  const cx = lx + ls / 2, cy = ly + ls / 2;
  g.save(); g.beginPath(); g.rect(lx, ly, ls, ls); g.clip(); g.lineWidth = 3;
  g.strokeStyle = '#33271f';
  for (let k = -ls; k < ls * 2; k += 16) { g.beginPath(); g.moveTo(lx + k, ly); g.lineTo(lx + k - ls, ly + ls); g.stroke(); }
  g.restore();
  g.fillStyle = '#262020'; g.fillRect(lx + 14, ly + 14, ls - 28, ls - 28);
  // Guy wires to the corner pillars
  g.strokeStyle = 'rgba(150,130,120,.4)'; g.lineWidth = 1.5;
  for (const [ax, ay] of [[lx + 16, ly + 16], [lx + ls - 16, ly + 16], [lx + 16, ly + ls - 16], [lx + ls - 16, ly + ls - 16]]) {
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(ax, ay); g.stroke();
  }
  // Lattice mast: nested squares with cross bracing
  for (const [half, w] of [[46, 5], [30, 4], [14, 3]] as const) {
    g.strokeStyle = '#6a584c'; g.lineWidth = w; g.strokeRect(cx - half, cy - half, half * 2, half * 2);
  }
  g.strokeStyle = '#584638'; g.lineWidth = 2; g.beginPath();
  g.moveTo(cx - 46, cy - 46); g.lineTo(cx + 46, cy + 46); g.moveTo(cx + 46, cy - 46); g.lineTo(cx - 46, cy + 46); g.stroke();
  // Beacon
  g.fillStyle = 'rgba(255,90,70,.25)'; g.beginPath(); g.arc(cx, cy, 20, 0, 7); g.fill();
  g.fillStyle = '#ff5a46'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill();
}
