import { reducedMotion } from '../core/env';

/** Campaign-finale confetti: two cannon bursts from the bottom corners, then a short shower from the top. */

const COLORS = ['#ffb547', '#ffcf7d', '#5fe3d0', '#e2483d', '#a6d06c', '#ece8dc'];
const GRAVITY = 520, DRAG = 0.9, SHOWER_SECONDS = 4.5, MAX_PIECES = 420;

interface Piece {
  x: number; y: number; vx: number; vy: number;
  rot: number; vr: number; w: number; h: number;
  /** Flutter phase: pieces flip as they fall, so their drawn width pulses. */
  flip: number; vf: number;
  color: string; round: boolean;
}

let raf = 0;
let pieces: Piece[] = [];
let active: HTMLCanvasElement | null = null;

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function piece(x: number, y: number, ang: number, speed: number): Piece {
  return {
    x, y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
    rot: rand(0, Math.PI * 2), vr: rand(-9, 9), w: rand(6, 11), h: rand(3, 6),
    flip: rand(0, Math.PI * 2), vf: rand(6, 14),
    color: COLORS[(Math.random() * COLORS.length) | 0], round: Math.random() < 0.18,
  };
}

/** Fire the confetti over the whole viewport. Does nothing for players who prefer reduced motion. */
export function startConfetti(canvas: HTMLCanvasElement) {
  stopConfetti();
  if (reducedMotion) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const fit = () => {
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  fit();
  canvas.hidden = false;
  active = canvas;

  const W = () => innerWidth, H = () => innerHeight;
  const burst = (fromLeft: boolean) => {
    const n = Math.min(110, Math.round(W() / 7));
    for (let k = 0; k < n; k++) {
      const ang = fromLeft ? rand(-1.35, -0.75) : rand(-2.39, -1.79);
      pieces.push(piece(fromLeft ? -10 : W() + 10, H() + 10, ang, rand(0.75, 1.25) * Math.max(620, H() * 1.15)));
    }
  };
  burst(true); burst(false);

  let last = performance.now(), age = 0, second = false, showerAcc = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; age += dt;
    if (canvas.width !== innerWidth * dpr || canvas.height !== innerHeight * dpr) fit();
    // A second, smaller volley, then a light shower from the top while the card is read
    if (!second && age > 0.7) { second = true; burst(true); burst(false); }
    if (age < SHOWER_SECONDS) {
      showerAcc += dt * Math.min(60, W() / 14);
      for (; showerAcc >= 1 && pieces.length < MAX_PIECES; showerAcc--) pieces.push(piece(rand(0, W()), -12, Math.PI / 2, rand(40, 120)));
    }

    ctx.clearRect(0, 0, W(), H());
    const drag = Math.pow(DRAG, dt * 6);
    for (const p of pieces) {
      p.vx *= drag; p.vy = p.vy * drag + GRAVITY * dt;
      // Terminal velocity plus a sideways sway, so falling pieces drift like paper
      if (p.vy > 170) p.vy = 170;
      p.x += (p.vx + Math.sin(p.flip) * 22) * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt; p.flip += p.vf * dt;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.h * 0.7, 0, 7); ctx.fill(); }
      else { const sx = Math.abs(Math.cos(p.flip)) * 0.85 + 0.15; ctx.fillRect((-p.w / 2) * sx, -p.h / 2, p.w * sx, p.h); }
      ctx.restore();
    }
    pieces = pieces.filter((p) => p.y < H() + 30 && p.x > -60 && p.x < W() + 60);
    if (pieces.length || age < SHOWER_SECONDS) raf = requestAnimationFrame(tick);
    else stopConfetti();
  };
  raf = requestAnimationFrame(tick);
}

/** Clear and hide the confetti (leaving the end screen, starting a run). */
export function stopConfetti() {
  cancelAnimationFrame(raf);
  raf = 0;
  pieces = [];
  if (active) {
    active.getContext('2d')?.clearRect(0, 0, active.width, active.height);
    active.hidden = true;
    active = null;
  }
}
