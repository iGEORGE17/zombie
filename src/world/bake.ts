import { CELL, MH, MW, T, Tile } from '../config';
import { type RNG, range, rangeInt } from '../core/rng';
import type { Theme } from '../stages';
import type { City } from './city';
import { isRoad } from './world';

export interface Layers {
  /** Full-map ground/roof art, drawn once. */
  ground: HTMLCanvasElement;
  /** 1 px per tile minimap base. */
  mini: HTMLCanvasElement;
}

/**
 * Pre-render the static city in the stage's theme.
 * Uses `r` after buildCity so decoration is seed-stable; the draw/RNG order must not change.
 */
export function bake(city: City, r: RNG, theme: Theme, goal: { i: number; j: number }): Layers {
  const { grid, roofs, trees } = city;
  const ground = document.createElement('canvas');
  ground.width = MW * T;
  ground.height = MH * T;
  const g = ground.getContext('2d')!;
  g.fillStyle = theme.ground;
  g.fillRect(0, 0, ground.width, ground.height);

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
        g.fillStyle = theme.park[1];
        for (let k = 0; k < 5; k++) g.fillRect(px + r() * T, py + r() * T, 2, 2);
        continue;
      }
      if (t === Tile.Compound) {
        g.fillStyle = theme.compoundFloor[0]; g.fillRect(px, py, T, T);
        g.strokeStyle = theme.compoundFloor[1]; g.strokeRect(px + 0.5, py + 0.5, T - 1, T - 1);
        continue;
      }
      if (!isRoad(x, y)) {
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

  // Wrecked cars (decoration only, not solid)
  for (let k = 0; k < 26; k++) {
    const x = rangeInt(r, 1, MW - 2), y = rangeInt(r, 1, MH - 2);
    if (grid[y * MW + x] !== Tile.Ground || !isRoad(x, y)) continue;
    g.save(); g.translate(x * T + T / 2, y * T + T / 2);
    const tilt = range(r, -0.6, 0.6);
    g.rotate(tilt + (r() < 0.5 ? Math.PI / 2 : 0));
    g.fillStyle = theme.cars[k % theme.cars.length]; g.fillRect(-14, -7, 28, 14);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(-6, -6, 12, 12);
    g.restore();
  }

  // Shadows
  g.fillStyle = 'rgba(0,0,0,.45)';
  for (const o of roofs) g.fillRect(o.x * T + 7, o.y * T + 7, o.w * T, o.h * T);
  for (const [x, y] of trees) {
    if (theme.props === 'trees') { g.beginPath(); g.arc(x * T + T / 2 + 5, y * T + T / 2 + 5, 15, 0, 7); g.fill(); }
    else g.fillRect(x * T + 6, y * T + 6, T - 4, T - 4);
  }

  // Roofs
  const { hue, sat, acSat, base } = theme.roof;
  for (const o of roofs) {
    const px = o.x * T, py = o.y * T, w = o.w * T, h = o.h * T, l = base + o.s * 7;
    g.fillStyle = `hsl(${hue} ${sat}% ${l}%)`; g.fillRect(px, py, w, h);
    g.strokeStyle = `hsl(${hue} ${sat}% ${l + 7}%)`; g.lineWidth = 2; g.strokeRect(px + 3, py + 3, w - 6, h - 6);
    for (const [ax, ay, as] of o.ac) {
      const s = Math.min(w, h) * as;
      g.fillStyle = `hsl(${hue} ${acSat}% ${l + 5}%)`; g.fillRect(px + ax * w, py + ay * h, s, s);
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(px + ax * w + s, py + ay * h + 3, 3, s);
    }
  }
  for (const [x, y] of trees) theme.props === 'trees' ? drawTree(g, x, y) : drawCrates(g, x, y);

  const lx = (goal.i * CELL + 2) * T, ly = (goal.j * CELL + 2) * T, ls = 7 * T;
  if (theme.compound === 'lab') drawLab(g, lx, ly, ls);
  else drawTower(g, lx, ly, ls);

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

  return { ground, mini };
}

type Ctx = CanvasRenderingContext2D;

function drawTree(g: Ctx, x: number, y: number) {
  const cx = x * T + T / 2, cy = y * T + T / 2;
  g.fillStyle = '#1f3524'; g.beginPath(); g.arc(cx, cy, 15, 0, 7); g.fill();
  g.fillStyle = '#2a4630'; g.beginPath(); g.arc(cx - 4, cy - 4, 8, 0, 7); g.fill();
}

/** Stacked shipping crates for industrial yards. */
function drawCrates(g: Ctx, x: number, y: number) {
  const px = x * T, py = y * T;
  g.fillStyle = '#3a2f22'; g.fillRect(px + 2, py + 2, T - 4, T - 4);
  g.strokeStyle = '#4d3f2d'; g.lineWidth = 2; g.strokeRect(px + 4, py + 4, T - 8, T - 8);
  g.beginPath(); g.moveTo(px + 4, py + 4); g.lineTo(px + T - 4, py + T - 4); g.stroke();
  g.fillStyle = '#463826'; g.fillRect(px + 9, py + 9, 12, 12);
}

/** Stage 1 lab: hazard-striped yard with a serum cross. */
function drawLab(g: Ctx, lx: number, ly: number, ls: number) {
  g.save(); g.beginPath(); g.rect(lx, ly, ls, ls); g.clip(); g.lineWidth = 8;
  for (let k = -ls; k < ls * 2; k += 22) {
    g.strokeStyle = '#3d3317'; g.beginPath(); g.moveTo(lx + k, ly); g.lineTo(lx + k - ls, ly + ls); g.stroke();
  }
  g.restore();
  g.fillStyle = '#1d2728'; g.fillRect(lx + 12, ly + 12, ls - 24, ls - 24);
  g.strokeStyle = '#5fe3d0'; g.globalAlpha = 0.35; g.lineWidth = 3;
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
  g.strokeStyle = '#2a201c';
  for (let k = -ls; k < ls * 2; k += 16) { g.beginPath(); g.moveTo(lx + k, ly); g.lineTo(lx + k - ls, ly + ls); g.stroke(); }
  g.restore();
  g.fillStyle = '#211c1c'; g.fillRect(lx + 14, ly + 14, ls - 28, ls - 28);
  // Guy wires to the corner pillars
  g.strokeStyle = 'rgba(150,130,120,.35)'; g.lineWidth = 1.5;
  for (const [ax, ay] of [[lx + 16, ly + 16], [lx + ls - 16, ly + 16], [lx + 16, ly + ls - 16], [lx + ls - 16, ly + ls - 16]]) {
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(ax, ay); g.stroke();
  }
  // Lattice mast: nested squares with cross bracing
  for (const [half, w] of [[46, 5], [30, 4], [14, 3]] as const) {
    g.strokeStyle = '#5a4a40'; g.lineWidth = w; g.strokeRect(cx - half, cy - half, half * 2, half * 2);
  }
  g.strokeStyle = '#4a3c33'; g.lineWidth = 2; g.beginPath();
  g.moveTo(cx - 46, cy - 46); g.lineTo(cx + 46, cy + 46); g.moveTo(cx + 46, cy - 46); g.lineTo(cx - 46, cy + 46); g.stroke();
  // Beacon
  g.fillStyle = 'rgba(255,90,70,.25)'; g.beginPath(); g.arc(cx, cy, 20, 0, 7); g.fill();
  g.fillStyle = '#ff5a46'; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill();
}
