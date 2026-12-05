import { CELL, MH, MW, T, Tile } from '../config';
import { type RNG, range, rangeInt } from '../core/rng';
import type { Theme } from '../stages';
import type { City } from './city';
import { isRoad, isSolid } from './world';

/** A static light baked into the level: street lamps and burning wrecks. */
export interface LevelLight { x: number; y: number; r: number; rgb: string; kind: 'lamp' | 'fire'; seed: number; broken?: boolean }

export interface Layers {
  /** Full-map ground/roof art, drawn once. */
  ground: HTMLCanvasElement;
  /** 1 px per tile minimap base. */
  mini: HTMLCanvasElement;
  lights: LevelLight[];
  /** Wrecked vehicles painted on the roads (the 3D renderer stands a model on each). */
  cars: { x: number; y: number; ang: number; color: string; burnt: boolean }[];
}

type Ctx = CanvasRenderingContext2D;

/**
 * Pre-render the static city in the stage's theme.
 * Uses `r` after buildCity, so the art is seed-stable and never changes the city layout.
 */
export function bake(city: City, r: RNG, theme: Theme, goal: { i: number; j: number }): Layers {
  const { grid, roofs, trees, decor } = city;
  const ground = document.createElement('canvas');
  ground.width = MW * T;
  ground.height = MH * T;
  const g = ground.getContext('2d')!;
  const lights: LevelLight[] = [];
  const cars: Layers['cars'] = [];
  const tile = (x: number, y: number) => (x < 0 || y < 0 || x >= MW || y >= MH ? Tile.Wall : grid[y * MW + x]);
  /** Open street (not water, deck, fence or a hall built over the road). */
  const road = (x: number, y: number) => tile(x, y) === Tile.Ground && isRoad(x, y);
  /** Border wall that faces open sea, drawn as water. */
  const seaWall = (x: number, y: number) =>
    (y === 0 && decor.sea.n) || (y === MH - 1 && decor.sea.s) || (x === 0 && decor.sea.w) || (x === MW - 1 && decor.sea.e);
  const wet = (x: number, y: number) => tile(x, y) === Tile.Water || (tile(x, y) === Tile.Wall && seaWall(x, y));
  const dirt = theme.roads === 'dirt';
  const [waterBase, waterRipple] = theme.water ?? ['#0f1a26', 'rgba(150,190,230,.10)'];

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
      if (tile(i * CELL + 5, Math.min(j * CELL + 5, MH - 2)) === Tile.Water) continue; // a flooded lot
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
      if (t === Tile.Water || (t === Tile.Wall && seaWall(x, y))) {
        drawWater(g, px, py, r, waterBase, waterRipple);
        // Foam and a dark quay lip on every edge that meets land
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          if (wet(x + dx, y + dy)) continue;
          const ex = dx > 0 ? px + T - 5 : px, ey = dy > 0 ? py + T - 5 : py, ew = dx ? 5 : T, eh = dy ? 5 : T;
          g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(ex, ey, ew, eh);
          g.fillStyle = 'rgba(210,230,240,.16)';
          g.fillRect(dx > 0 ? px + T - 7 : dx < 0 ? px + 5 : px, dy > 0 ? py + T - 7 : dy < 0 ? py + 5 : py, dx ? 2 : T, dy ? 2 : T);
        }
        continue;
      }
      if (t === Tile.Deck) {
        drawDeck(g, px, py, x, y, theme.deck ?? '#4a3b2a');
        continue;
      }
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

  // Lane markings, broken wherever the street is (water, a hall, a barricade)
  g.strokeStyle = theme.lane; g.lineWidth = 2; g.setLineDash([12, 14]);
  const lane = (n: number, open: (k: number) => boolean, at: (k: number) => [number, number]) => {
    g.beginPath();
    for (let k = 1, s = -1; k <= n; k++) {
      const ok = k < n && open(k);
      if (ok && s < 0) s = k;
      if (!ok && s >= 0) { g.moveTo(...at(s)); g.lineTo(...at(k)); s = -1; }
    }
    g.stroke();
  };
  for (let i = 0; i * CELL < MW && !dirt; i++) {
    const x = (i * CELL + 1) * T;
    if (x <= T) continue;
    lane(MH - 1, (y) => road(i * CELL, y) && road(i * CELL + 1, y), (y) => [x, y * T]);
  }
  for (let j = 0; j * CELL < MH && !dirt; j++) {
    const y = (j * CELL + 1) * T;
    if (y <= T) continue;
    lane(MW - 1, (x) => road(x, j * CELL) && road(x, j * CELL + 1), (x) => [x * T, y]);
  }
  g.setLineDash([]);

  // Crosswalk stripes on some intersection approaches
  for (let j = 1; j * CELL < MH - 1; j++)
    for (let i = 1; i * CELL < MW - 1; i++) {
      const cx = i * CELL * T, cy = j * CELL * T;
      if (r() < 0.55 && !dirt && road(i * CELL, j * CELL)) {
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
      if (road(x, y)) return { x: (x + r()) * T, y: (y + r()) * T };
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
    if (!road(x, y)) continue;
    const cx = x * T + T / 2, cy = y * T + T / 2, tilt = range(r, -0.6, 0.6) + (r() < 0.5 ? Math.PI / 2 : 0);
    const burning = r() < 0.22;
    drawCar(g, cx, cy, tilt, burning ? '#1b1715' : theme.cars[k % theme.cars.length], burning);
    cars.push({ x: cx, y: cy, ang: tilt, color: theme.cars[k % theme.cars.length], burnt: burning });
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
        if (tile(Math.floor(lx / T), Math.floor(ly / T)) !== Tile.Ground) continue;
        const hx = lx + sx * 14, hy = ly + sy * 14;
        g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(lx + 3, ly + 3, 4, 0, 7); g.fill();
        g.strokeStyle = '#3c3f47'; g.lineWidth = 3; seg(g, lx, ly, hx, hy);
        g.fillStyle = '#4a4e58'; g.beginPath(); g.arc(lx, ly, 3.5, 0, 7); g.fill();
        g.fillStyle = '#5a5e68'; g.beginPath(); g.ellipse(hx, hy, 6, 4, Math.atan2(sy, sx), 0, 7); g.fill();
        g.fillStyle = '#f3e3b5'; g.beginPath(); g.arc(hx, hy, 2.6, 0, 7); g.fill();
        lights.push({ x: hx, y: hy, r: 170, rgb: '255,214,150', kind: 'lamp', seed: r() * 100, broken: r() < 0.18 });
      }
    }

  // Rail lines, only on open street
  for (const [x0, y0, x1, y1] of decor.rails) {
    const wide = x1 - x0 > y1 - y0;
    for (let k = wide ? x0 : y0; k <= (wide ? x1 : y1); k++) {
      const [tx, ty] = wide ? [k, y0] : [x0, k];
      if (!road(tx, ty) || !road(wide ? tx : tx + 1, wide ? ty + 1 : ty)) continue;
      drawRail(g, tx, ty, wide);
    }
  }

  // Fences and barricades, then the open checkpoints in them
  for (let y = 1; y < MH - 1; y++)
    for (let x = 1; x < MW - 1; x++) {
      if (tile(x, y) !== Tile.Fence) continue;
      const block = (tx: number, ty: number) => (tile(tx, ty) === Tile.Fence || isSolid(tile(tx, ty)) ? 1 : 0);
      drawFence(g, x, y, block(x - 1, y) + block(x + 1, y) >= block(x, y - 1) + block(x, y + 1), theme.fence ?? '#8a9198');
    }
  for (const gate of decor.gates) drawGate(g, gate);

  // Any kind of tree (the 3D renderer gives each its own shape; flat art draws them all as canopies)
  const leafy = theme.props === 'trees' || theme.props === 'palms' || theme.props === 'baobab' || theme.props === 'mangrove';
  // Shadows: a hard contact shadow plus a soft long one
  for (const [ox, a] of [[12, 0.22], [6, 0.38]] as const) {
    g.fillStyle = `rgba(0,0,0,${a})`;
    for (const o of roofs) g.fillRect(o.x * T + ox, o.y * T + ox, o.w * T, o.h * T);
  }
  for (const [x, y] of decor.palms) {
    g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.arc(x * T + T / 2 + 6, y * T + T / 2 + 6, 16, 0, 7); g.fill();
  }
  for (const [x, y] of trees) {
    g.fillStyle = 'rgba(0,0,0,.4)';
    if (leafy) { g.beginPath(); g.arc(x * T + T / 2 + 6, y * T + T / 2 + 6, 16, 0, 7); g.fill(); }
    else if (theme.props === 'barrels') { g.beginPath(); g.arc(x * T + T / 2 + 5, y * T + T / 2 + 5, 12, 0, 7); g.fill(); }
    else g.fillRect(x * T + 6, y * T + 6, T - 4, T - 4);
  }

  // Roofs: parapet, panels, AC units, skylights, water tanks
  const { hue, sat, acSat, base } = theme.roof;
  for (const o of roofs) {
    if (o.tint !== undefined) { drawContainer(g, o.x * T, o.y * T, o.w * T, o.h * T, o.tint, o.s); continue; }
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
  for (const [x, y] of trees) {
    if (leafy) drawTree(g, x, y, r);
    else if (theme.props === 'barrels') drawBarrels(g, x, y, r);
    else drawCrates(g, x, y);
  }
  for (const [x, y] of decor.palms) drawTree(g, x, y, r);
  for (const b of decor.boats) drawBoat(g, b.x * T, b.y * T, b.rot);

  const lx = (goal.i * CELL + 2) * T, ly = (goal.j * CELL + 2) * T, ls = 7 * T;
  ({ lab: drawLab, tower: drawTower, hospital: drawHospital, dock: drawDock, bunker: drawBunker })[theme.compound](g, lx, ly, ls);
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
    [Tile.Water]: c.water ?? [14, 26, 40], [Tile.Deck]: c.deck ?? [74, 60, 42], [Tile.Fence]: c.fence ?? [120, 124, 130],
  };
  for (let i = 0; i < MW * MH; i++) {
    const t = grid[i], x = i % MW, y = (i / MW) | 0;
    const px = t === Tile.Wall && seaWall(x, y) ? col[Tile.Water] : t === Tile.Ground && isRoad(x, y) ? c.road : col[t];
    img.data.set([...px, 255], i * 4);
  }
  m.putImageData(img, 0, 0);

  return { ground, mini, lights, cars };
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

/** Toxic barrels, two or three to a tile. */
function drawBarrels(g: Ctx, x: number, y: number, r: RNG) {
  const n = r() < 0.5 ? 2 : 3;
  for (let k = 0; k < n; k++) {
    const bx = x * T + 9 + (k % 2) * 13 + (k === 2 ? 6 : 0), by = y * T + 10 + (k > 1 ? 12 : 0) + (k === 1 ? 2 : 0);
    g.fillStyle = k % 2 ? '#6b5a24' : '#56602a'; g.beginPath(); g.arc(bx, by, 7, 0, 7); g.fill();
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.5; g.beginPath(); g.arc(bx, by, 5, 0, 7); g.stroke();
    g.fillStyle = '#d8c84a'; g.beginPath(); g.arc(bx, by, 1.8, 0, 7); g.fill();
  }
}

/** Stage 3 hospital isolation yard: helipad with an H, red-cross roof marks, quarantine tape. */
function drawHospital(g: Ctx, lx: number, ly: number, ls: number) {
  const cx = lx + ls / 2, cy = ly + ls / 2;
  g.fillStyle = '#26323a'; g.fillRect(lx + 12, ly + 12, ls - 24, ls - 24);
  g.strokeStyle = '#d8c84a'; g.lineWidth = 5; g.setLineDash([14, 10]);
  g.strokeRect(lx + 14, ly + 14, ls - 28, ls - 28); g.setLineDash([]);
  g.strokeStyle = 'rgba(230,235,240,.55)'; g.lineWidth = 4;
  g.beginPath(); g.arc(cx, cy, 58, 0, 7); g.stroke();
  g.fillStyle = 'rgba(230,235,240,.6)';
  g.fillRect(cx - 22, cy - 26, 9, 52); g.fillRect(cx + 13, cy - 26, 9, 52); g.fillRect(cx - 13, cy - 4, 26, 8);
  g.fillStyle = 'rgba(200,50,45,.7)';
  for (const [px, py] of [[lx + 34, ly + 34], [lx + ls - 34, ly + ls - 34]]) { g.fillRect(px - 9, py - 3, 18, 6); g.fillRect(px - 3, py - 9, 6, 18); }
}

/** Stage 4 east pier: plank decking, bollards, mooring ropes. The boat itself is the goal item. */
function drawDock(g: Ctx, lx: number, ly: number, ls: number) {
  g.fillStyle = '#3a3026'; g.fillRect(lx + 8, ly + 8, ls - 16, ls - 16);
  g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1.5;
  for (let y = ly + 8; y < ly + ls - 8; y += 12) seg(g, lx + 8, y, lx + ls - 8, y);
  g.fillStyle = 'rgba(30,50,80,.55)'; g.fillRect(lx + ls / 2 - 46, ly + ls / 2 - 22, 92, 44); // water slip
  g.strokeStyle = 'rgba(120,170,220,.25)'; g.lineWidth = 1.5;
  for (let k = 0; k < 4; k++) seg(g, lx + ls / 2 - 40 + k * 22, ly + ls / 2 - 16 + k * 8, lx + ls / 2 - 26 + k * 22, ly + ls / 2 - 16 + k * 8);
  g.fillStyle = '#1a1a1c';
  for (const [bx, by] of [[lx + 26, ly + 26], [lx + ls - 26, ly + 26], [lx + 26, ly + ls - 26], [lx + ls - 26, ly + ls - 26]]) { g.beginPath(); g.arc(bx, by, 6, 0, 7); g.fill(); }
  g.strokeStyle = '#b89a6a'; g.lineWidth = 2;
  seg(g, lx + 26, ly + 26, lx + ls / 2 - 20, ly + ls / 2 - 10); seg(g, lx + ls - 26, ly + ls - 26, lx + ls / 2 + 20, ly + ls / 2 + 10);
}

/** Stage 5 core: blast-door ring around the synthesiser, cables, violet warning stripes. */
function drawBunker(g: Ctx, lx: number, ly: number, ls: number) {
  const cx = lx + ls / 2, cy = ly + ls / 2;
  g.save(); g.beginPath(); g.rect(lx, ly, ls, ls); g.clip(); g.lineWidth = 8;
  for (let k = -ls; k < ls * 2; k += 22) { g.strokeStyle = '#3a2d4a'; g.beginPath(); g.moveTo(lx + k, ly); g.lineTo(lx + k - ls, ly + ls); g.stroke(); }
  g.restore();
  g.fillStyle = '#231f2e'; g.fillRect(lx + 12, ly + 12, ls - 24, ls - 24);
  g.strokeStyle = '#4a4060'; g.lineWidth = 10; g.beginPath(); g.arc(cx, cy, 62, 0, 7); g.stroke();
  g.strokeStyle = 'rgba(200,140,255,.45)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, 52, 0, 7); g.stroke();
  g.strokeStyle = '#15131c'; g.lineWidth = 4;
  for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; seg(g, cx + Math.cos(a) * 66, cy + Math.sin(a) * 66, cx + Math.cos(a) * 100, cy + Math.sin(a) * 100); }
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

/** Open water: base colour plus a few short ripple strokes. */
function drawWater(g: Ctx, px: number, py: number, r: RNG, base: string, ripple: string) {
  g.fillStyle = base; g.fillRect(px, py, T, T);
  g.strokeStyle = ripple; g.lineWidth = 1.2;
  for (let k = 0; k < 2; k++) {
    const x = px + range(r, 3, T - 12), y = py + range(r, 4, T - 4), w = range(r, 6, 12);
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + w / 2, y - 2.5, x + w, y); g.stroke();
  }
}

/** Pier planking: boards across the pier, dark gaps, a post at every other tile. */
function drawDeck(g: Ctx, px: number, py: number, x: number, y: number, wood: string) {
  g.fillStyle = 'rgba(8,14,22,1)'; g.fillRect(px, py, T, T);
  g.fillStyle = wood; g.fillRect(px, py + 1, T, T - 2);
  g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 1;
  for (let k = 4; k < T; k += 6) seg(g, px + k, py + 1, px + k, py + T - 1);
  g.fillStyle = 'rgba(255,230,190,.05)'; g.fillRect(px, py + 1, T, 3);
  if ((x + y) % 2 === 0) { g.fillStyle = '#231a12'; g.beginPath(); g.arc(px + 4, py + 4, 3, 0, 7); g.fill(); }
}

/** Two steel rails on timber sleepers along a 2-tile road. */
function drawRail(g: Ctx, tx: number, ty: number, wide: boolean) {
  g.save();
  g.translate(wide ? tx * T : (tx + 1) * T, wide ? (ty + 1) * T : ty * T);
  if (!wide) g.rotate(Math.PI / 2);
  g.fillStyle = 'rgba(40,30,22,.85)';
  for (let k = 3; k < T; k += 8) g.fillRect(k, -13, 4, 26);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, -8, T, 2); g.fillRect(0, 7, T, 2);
  g.fillStyle = '#7d7f84'; g.fillRect(0, -9, T, 2); g.fillRect(0, 6, T, 2);
  g.restore();
}

/** Chain-link panel with posts; `across` = the panel runs east–west. */
function drawFence(g: Ctx, x: number, y: number, across: boolean, steel: string) {
  g.save();
  g.translate(x * T + T / 2, y * T + T / 2);
  if (!across) g.rotate(Math.PI / 2);
  g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(-T / 2 + 4, 4, T, 7);
  g.fillStyle = 'rgba(20,24,28,.55)'; g.fillRect(-T / 2, -7, T, 14);
  g.strokeStyle = steel; g.globalAlpha = 0.55; g.lineWidth = 1;
  for (let k = -T / 2; k < T / 2; k += 5) { seg(g, k, -7, k + 5, 7); seg(g, k + 5, -7, k, 7); }
  g.globalAlpha = 1; g.lineWidth = 2.5; seg(g, -T / 2, -7, T / 2, -7);
  g.fillStyle = '#d8c84a'; g.fillRect(-T / 2, -1, T, 3); // quarantine tape
  g.fillStyle = '#2a2b2e'; for (let k = -T / 2 + 4; k < T / 2; k += 8) g.fillRect(k, -1, 4, 3);
  g.fillStyle = steel; g.beginPath(); g.arc(-T / 2 + 1, -7, 3.5, 0, 7); g.fill();
  g.restore();
}

/** Checkpoint: hazard-striped posts at either end of the gap and a raised boom. */
function drawGate(g: Ctx, [x0, y0, x1, y1]: [number, number, number, number]) {
  const across = x1 - x0 >= y1 - y0;
  const ends: [number, number][] = across ? [[x0 * T - 2, (y0 + 0.5) * T], [(x1 + 1) * T + 2, (y0 + 0.5) * T]] : [[(x0 + 0.5) * T, y0 * T - 2], [(x0 + 0.5) * T, (y1 + 1) * T + 2]];
  for (const [px, py] of ends) {
    g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(px - 4, py - 4, 11, 11);
    g.fillStyle = '#d8c84a'; g.fillRect(px - 5, py - 5, 10, 10);
    g.fillStyle = '#26262a'; g.fillRect(px - 5, py - 1, 10, 3);
  }
  const [bx, by] = ends[0];
  g.strokeStyle = '#c23b2e'; g.lineWidth = 3; g.setLineDash([6, 6]);
  seg(g, bx, by, bx + (across ? 10 : 22), by - (across ? 22 : -10)); g.setLineDash([]);
}

/** Corrugated shipping container, seen from above. */
function drawContainer(g: Ctx, px: number, py: number, w: number, h: number, hue: number, s: number) {
  const l = 24 + s * 8;
  g.fillStyle = `hsl(${hue} 38% ${l - 8}%)`; g.fillRect(px + 1, py + 1, w - 2, h - 2);
  g.fillStyle = `hsl(${hue} 38% ${l}%)`; g.fillRect(px + 3, py + 3, w - 6, h - 6);
  g.strokeStyle = `hsl(${hue} 36% ${l - 6}%)`; g.lineWidth = 1.5;
  if (w > h) for (let k = px + 6; k < px + w - 4; k += 5) seg(g, k, py + 3, k, py + h - 3);
  else for (let k = py + 6; k < py + h - 4; k += 5) seg(g, px + 3, k, px + w - 3, k);
  g.fillStyle = 'rgba(255,255,255,.07)'; g.fillRect(px + 3, py + 3, w - 6, 2);
}

/** A small moored boat: hull, cabin, wake-free (it isn't going anywhere). */
function drawBoat(g: Ctx, x: number, y: number, rot: number) {
  g.save(); g.translate(x, y); g.rotate(rot);
  g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(4, 4, 30, 11, 0, 0, 7); g.fill();
  g.fillStyle = '#c9c4b6';
  g.beginPath(); g.moveTo(-28, -9); g.lineTo(16, -9); g.quadraticCurveTo(32, 0, 16, 9); g.lineTo(-28, 9); g.closePath(); g.fill();
  g.strokeStyle = '#6a3a26'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#3a4a5e'; g.fillRect(-16, -6, 18, 12);
  g.fillStyle = 'rgba(150,200,240,.35)'; g.fillRect(-2, -5, 3, 10);
  g.strokeStyle = '#b89a6a'; g.lineWidth = 1.5; seg(g, 18, 0, 34, -10);
  g.restore();
}
