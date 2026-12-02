/**
 * Synthesised sound effects: oscillators and filtered noise, no audio files.
 * `play(name, at?)` places a sound in the world relative to the listener (the player):
 * quieter with distance, panned left/right, culled when far away.
 */
import { safely } from '../core/guard';
import { engine } from './engine';

export type SfxName =
  | 'shot' | 'enemyShot' | 'bossShot' | 'acid' | 'hit' | 'hitHuman' | 'killZombie' | 'killHuman' | 'killBig'
  | 'bat' | 'ricochet' | 'hurt' | 'ammo' | 'med' | 'vial' | 'piece' | 'powerUp' | 'locked'
  | 'bossAlert' | 'windup' | 'charge' | 'pounce' | 'scream' | 'groan' | 'heartbeat' | 'streak'
  | 'click' | 'win' | 'lose' | 'start'
  | 'burst' | 'glass' | 'nova' | 'split' | 'roar'
  | 'shotgun' | 'smg' | 'flamer' | 'launch' | 'boom' | 'dash' | 'equip';

interface Opts { x?: number; y?: number; power?: number; streak?: number }

/** Minimum seconds between two plays of the same sound, and how many may overlap. */
const LIMIT: Partial<Record<SfxName, [gap: number, voices: number]>> = {
  shot: [0.03, 6], enemyShot: [0.05, 4], bossShot: [0.08, 2], hit: [0.035, 4], hitHuman: [0.04, 3],
  killZombie: [0.04, 4], killHuman: [0.05, 3], ricochet: [0.08, 2], hurt: [0.12, 2], groan: [0.6, 2], pounce: [0.15, 2],
  acid: [0.1, 2], ammo: [0.05, 2], heartbeat: [0.5, 1], click: [0.03, 2],
  burst: [0.08, 3], glass: [0.06, 3], nova: [0.3, 1], split: [0.5, 1], roar: [1, 1],
  shotgun: [0.1, 2], smg: [0.05, 4], flamer: [0.09, 2], launch: [0.1, 2], boom: [0.05, 3], dash: [0.1, 1], equip: [0.1, 1],
};
const DEFAULT_LIMIT: [number, number] = [0.02, 3];
const MAX_VOICES = 28;
/** World px: full volume inside NEAR, silent beyond FAR. */
const NEAR = 160, FAR = 1100;

const listener = { x: 0, y: 0 };

let rain: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
/** Rain ambience: a filtered noise loop under everything while a rain stage is live. */
export function setRain(on: boolean) {
  safely('rain', () => rainNow(on));
}

function rainNow(on: boolean) {
  const ctx = engine.ctx;
  if (!ctx) { if (on) engine.onReady(() => setRain(true)); return; }
  if (on === !!rain) return;
  const t = ctx.currentTime;
  if (!on && rain) {
    const r = rain;
    r.gain.gain.setTargetAtTime(0.0001, t, 0.3);
    r.src.stop(t + 1.5);
    rain = null;
    return;
  }
  const src = ctx.createBufferSource();
  src.buffer = engine.noise; src.loop = true;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.setTargetAtTime(0.09, t, 0.8);
  src.connect(hp).connect(lp).connect(gain).connect(engine.sfx);
  src.start(t);
  rain = { src, gain };
}
export function setListener(x: number, y: number) { listener.x = x; listener.y = y; }

const lastPlay = new Map<SfxName, number>();
const active = new Map<SfxName, number[]>();
let voices: number[] = [];

export function play(name: SfxName, o: Opts = {}) {
  const ctx = engine.ctx;
  if (!ctx || !engine.live || !engine.sfxOn) return;
  const t = ctx.currentTime;

  let vol = 1, pan = 0;
  if (o.x !== undefined && o.y !== undefined) {
    const dx = o.x - listener.x, dy = o.y - listener.y, d = Math.hypot(dx, dy);
    if (d > FAR) return;
    vol = d <= NEAR ? 1 : Math.pow(1 - (d - NEAR) / (FAR - NEAR), 1.6);
    pan = Math.max(-0.85, Math.min(0.85, dx / 520));
    if (vol < 0.03) return;
  }

  const [gap, cap] = LIMIT[name] ?? DEFAULT_LIMIT;
  if (t - (lastPlay.get(name) ?? -1) < gap) return;
  const mine = (active.get(name) ?? []).filter((end) => end > t);
  voices = voices.filter((end) => end > t);
  if (mine.length >= cap || voices.length >= MAX_VOICES) return;

  // Sound is decoration: a voice that fails to build (old WebAudio, odd values) is skipped, never fatal.
  let dur = 0;
  if (!safely(`sfx ${name}`, () => { dur = SOUNDS[name](new Voice(ctx, t, vol, pan), o); })) return;
  lastPlay.set(name, t);
  mine.push(t + dur); active.set(name, mine);
  voices.push(t + dur);
}

/** Building blocks for one sound: everything routes into a gain → panner → sfx bus (+ optional reverb). */
class Voice {
  readonly out: GainNode;
  constructor(readonly ctx: AudioContext, readonly t: number, vol: number, pan: number) {
    this.out = ctx.createGain();
    this.out.gain.value = vol;
    if (pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      this.out.connect(p).connect(engine.sfx);
    } else this.out.connect(engine.sfx);
  }

  /** Also send this voice to the shared reverb. */
  wet(amount: number) {
    const s = this.ctx.createGain();
    s.gain.value = amount;
    this.out.connect(s).connect(engine.verb);
    return this;
  }

  /** Gain with a fast attack and exponential decay. */
  env(at: number, peak: number, attack: number, decay: number, dest: AudioNode = this.out) {
    const g = this.ctx.createGain(), t = this.t + at;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }

  osc(type: OscillatorType, f0: number, f1: number, at: number, dur: number, dest: AudioNode) {
    const o = this.ctx.createOscillator(), t = this.t + at;
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    o.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }

  noise(at: number, dur: number, dest: AudioNode, rate = 1) {
    const s = this.ctx.createBufferSource(), t = this.t + at;
    s.buffer = engine.noise; s.loop = true; s.playbackRate.value = rate;
    s.connect(dest);
    s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.05);
    return s;
  }

  filter(type: BiquadFilterType, f0: number, dest: AudioNode, q = 0.8, f1?: number, at = 0, dur = 0) {
    const f = this.ctx.createBiquadFilter(), t = this.t + at;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== undefined) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    f.connect(dest);
    return f;
  }

  /** Soft clipper for grit. */
  drive(amount: number, dest: AudioNode) {
    const ws = this.ctx.createWaveShaper(), n = 256, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; curve[i] = Math.tanh(x * amount); }
    ws.curve = curve;
    ws.connect(dest);
    return ws;
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** A thud: pitched-down sine. */
function thump(v: Voice, at: number, f0: number, f1: number, peak: number, decay: number) {
  v.osc('sine', f0, f1, at, decay + 0.02, v.env(at, peak, 0.003, decay));
}

/** Each sound returns its length in seconds (for voice counting). */
const SOUNDS: Record<SfxName, (v: Voice, o: Opts) => number> = {
  shot(v, o) {
    const pw = o.power ?? 0, k = rnd(0.94, 1.06);
    // Crack: bright noise burst, darker and fatter as firepower rises
    v.noise(0, 0.14, v.filter('lowpass', 7000 * k - pw * 600, v.drive(1.6 + pw * 0.4, v.env(0, 0.3 + pw * 0.03, 0.001, 0.09 + pw * 0.015)), 0.7, 900, 0, 0.12));
    // Body: low thump
    thump(v, 0, 190 * k - pw * 12, 48, 0.42 + pw * 0.04, 0.1 + pw * 0.012);
    // Mechanical click tail
    v.noise(0.035, 0.03, v.filter('bandpass', 3200, v.env(0.035, 0.08, 0.001, 0.02), 4));
    v.wet(0.08);
    return 0.25;
  },
  enemyShot(v) {
    const k = rnd(0.9, 1.1);
    v.noise(0, 0.12, v.filter('lowpass', 3200 * k, v.drive(1.4, v.env(0, 0.42, 0.001, 0.08)), 0.7, 700, 0, 0.1));
    thump(v, 0, 140 * k, 50, 0.45, 0.08);
    v.wet(0.15);
    return 0.2;
  },
  bossShot(v) {
    v.noise(0, 0.18, v.filter('lowpass', 2600, v.drive(2.2, v.env(0, 0.6, 0.001, 0.12)), 0.7, 500, 0, 0.15));
    thump(v, 0, 120, 36, 0.8, 0.14);
    v.wet(0.2);
    return 0.3;
  },
  acid(v) {
    v.noise(0, 0.22, v.filter('bandpass', 500, v.env(0, 0.35, 0.02, 0.18), 3, 2400, 0, 0.18));
    v.osc('sine', 700, 180, 0.02, 0.2, v.env(0.02, 0.25, 0.005, 0.18));
    return 0.3;
  },
  hit(v) {
    v.noise(0, 0.07, v.filter('lowpass', 1400, v.env(0, 0.45, 0.001, 0.06), 1, 400, 0, 0.06));
    thump(v, 0, 230 * rnd(0.85, 1.15), 70, 0.4, 0.07);
    return 0.12;
  },
  hitHuman(v) {
    v.noise(0, 0.06, v.filter('bandpass', 1800, v.env(0, 0.4, 0.001, 0.05), 1.4));
    thump(v, 0, 260, 90, 0.35, 0.06);
    return 0.1;
  },
  killZombie(v) {
    const k = rnd(0.85, 1.15);
    // Wet squelch
    v.noise(0, 0.3, v.filter('lowpass', 1600 * k, v.env(0, 0.5, 0.004, 0.24), 3, 180, 0, 0.26));
    thump(v, 0, 160 * k, 45, 0.6, 0.16);
    // Dying groan
    const f = v.filter('bandpass', 650 * k, v.env(0.02, 0.18, 0.03, 0.32), 5);
    v.osc('sawtooth', 120 * k, 62 * k, 0.02, 0.36, f);
    return 0.45;
  },
  killHuman(v) {
    thump(v, 0, 140, 50, 0.65, 0.18);
    v.noise(0, 0.1, v.filter('bandpass', 1200, v.env(0, 0.3, 0.002, 0.08), 1.5));
    const f = v.filter('bandpass', 900, v.env(0.01, 0.16, 0.01, 0.16), 4);
    v.osc('square', 230, 120, 0.01, 0.18, f);
    return 0.3;
  },
  killBig(v) {
    v.noise(0, 0.9, v.filter('lowpass', 1200, v.drive(2, v.env(0, 0.8, 0.005, 0.8)), 1, 90, 0, 0.8));
    thump(v, 0, 90, 28, 1, 0.7);
    const f = v.filter('bandpass', 500, v.env(0.05, 0.4, 0.05, 1.1), 3);
    v.osc('sawtooth', 160, 40, 0.05, 1.1, f);
    v.wet(0.5);
    return 1.3;
  },
  bat(v) {
    v.noise(0, 0.18, v.filter('bandpass', 380, v.env(0, 0.9, 0.05, 0.12), 2.5, 2200, 0, 0.16));
    return 0.22;
  },
  ricochet(v) {
    if (Math.random() < 0.6) {
      v.noise(0, 0.04, v.filter('highpass', 2500, v.env(0, 0.1, 0.001, 0.03)));
      return 0.06;
    }
    const f = rnd(2200, 3400);
    v.osc('sine', f, f * 0.62, 0, 0.16, v.env(0, 0.07, 0.002, 0.15));
    return 0.18;
  },
  hurt(v) {
    thump(v, 0, 110, 38, 0.8, 0.2);
    v.noise(0, 0.12, v.filter('lowpass', 900, v.env(0, 0.3, 0.002, 0.1)));
    return 0.25;
  },
  ammo(v) {
    for (const [at, f] of [[0, 1500], [0.06, 1050], [0.11, 1900]] as const)
      v.noise(at, 0.03, v.filter('bandpass', f, v.env(at, 0.75, 0.001, 0.025), 6));
    return 0.18;
  },
  med(v) {
    v.osc('triangle', 520, 520, 0, 0.18, v.env(0, 0.22, 0.01, 0.16));
    v.osc('triangle', 780, 780, 0.08, 0.22, v.env(0.08, 0.22, 0.01, 0.2));
    v.wet(0.25);
    return 0.35;
  },
  vial(v) {
    for (let i = 0; i < 4; i++) {
      const at = i * 0.045, f = 420 + i * 160 + rnd(-30, 30);
      v.osc('sine', f, f * 1.6, at, 0.07, v.env(at, 0.26, 0.004, 0.06));
    }
    v.osc('triangle', 990, 990, 0.18, 0.25, v.env(0.18, 0.12, 0.01, 0.24));
    v.wet(0.3);
    return 0.5;
  },
  piece(v) {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const at = i * 0.09;
      v.osc('triangle', f, f, at, 0.7, v.env(at, 0.22, 0.008, 0.65));
      v.osc('sine', f * 2, f * 2, at, 0.4, v.env(at, 0.05, 0.008, 0.35));
    });
    v.wet(0.6);
    return 1.1;
  },
  powerUp(v) {
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const at = i * 0.06;
      v.osc('square', f, f, at, 0.14, v.filter('lowpass', 3000, v.env(at, 0.1, 0.004, 0.13)));
    });
    v.osc('sawtooth', 220, 880, 0, 0.35, v.filter('lowpass', 2000, v.env(0, 0.08, 0.05, 0.3)));
    v.wet(0.35);
    return 0.6;
  },
  locked(v) {
    v.osc('square', 140, 140, 0, 0.12, v.filter('lowpass', 900, v.env(0, 0.16, 0.003, 0.11)));
    v.osc('square', 140, 140, 0.16, 0.18, v.filter('lowpass', 900, v.env(0.16, 0.16, 0.003, 0.17)));
    return 0.4;
  },
  bossAlert(v) {
    // Low brass-like swell with a dissonant fifth
    for (const f of [55, 82.4, 58.3]) {
      const lp = v.filter('lowpass', 200, v.env(0, 0.22, 0.35, 1.4), 1.2, 1400, 0, 0.5);
      v.osc('sawtooth', f, f * 0.98, 0, 1.8, lp);
    }
    thump(v, 0, 70, 30, 0.9, 0.6);
    v.wet(0.6);
    return 1.9;
  },
  windup(v) {
    const lp = v.filter('lowpass', 300, v.drive(2, v.env(0, 0.35, 0.5, 0.25)), 2, 1600, 0, 0.7);
    v.osc('sawtooth', 55, 160, 0, 0.75, lp);
    v.noise(0, 0.75, v.filter('lowpass', 200, v.env(0, 0.25, 0.5, 0.25), 1, 900, 0, 0.7));
    return 0.8;
  },
  pounce(v) {
    // A runner's snarl as it crouches: a rising rasp, then a sharp hiss
    const f = v.filter('bandpass', 900, v.drive(2.5, v.env(0, 0.3, 0.04, 0.3)), 5, 1900, 0, 0.32);
    v.osc('sawtooth', 140, 230, 0, 0.36, f);
    v.noise(0.18, 0.3, v.filter('highpass', 2200, v.env(0.18, 0.16, 0.02, 0.26)));
    return 0.5;
  },
  charge(v) {
    v.noise(0, 0.5, v.filter('lowpass', 400, v.env(0, 0.55, 0.02, 0.45), 1, 120, 0, 0.5));
    thump(v, 0, 80, 30, 0.7, 0.3);
    return 0.55;
  },
  scream(v) {
    const vib = v.ctx.createOscillator(), depth = v.ctx.createGain();
    vib.frequency.value = 9; depth.gain.value = 40; vib.connect(depth);
    vib.start(v.t); vib.stop(v.t + 1.3);
    for (const [f, q] of [[700, 6], [1300, 8]] as const) {
      const bp = v.filter('bandpass', f, v.drive(3, v.env(0, 0.4, 0.08, 1.05)), q);
      const o = v.osc('sawtooth', 240, 150, 0, 1.15, bp);
      o.frequency.linearRampToValueAtTime(420, v.t + 0.35);
      depth.connect(o.frequency);
    }
    v.noise(0, 1.1, v.filter('bandpass', 1800, v.env(0, 0.18, 0.1, 0.9), 1));
    v.wet(0.7);
    return 1.3;
  },
  groan(v) {
    const k = rnd(0.75, 1.3), dur = rnd(0.6, 1.1);
    const f = v.filter('bandpass', rnd(380, 720), v.env(0, 0.26, dur * 0.35, dur * 0.65), 6);
    const o = v.osc('sawtooth', 95 * k, 70 * k, 0, dur, f);
    o.frequency.linearRampToValueAtTime(115 * k, v.t + dur * 0.4);
    v.wet(0.25);
    return dur;
  },
  heartbeat(v) {
    thump(v, 0, 70, 40, 0.55, 0.12);
    thump(v, 0.17, 62, 38, 0.4, 0.14);
    return 0.35;
  },
  streak(v, o) {
    const f = 660 * Math.pow(1.06, Math.min(12, o.streak ?? 3));
    v.osc('triangle', f, f, 0, 0.12, v.env(0, 0.12, 0.004, 0.11));
    v.osc('triangle', f * 1.5, f * 1.5, 0.07, 0.16, v.env(0.07, 0.12, 0.004, 0.15));
    v.wet(0.3);
    return 0.3;
  },
  click(v) {
    v.osc('square', 1300, 900, 0, 0.03, v.filter('lowpass', 4000, v.env(0, 0.08, 0.001, 0.03)));
    return 0.05;
  },
  start(v) {
    thump(v, 0, 120, 40, 0.5, 0.4);
    v.noise(0, 0.6, v.filter('bandpass', 300, v.env(0, 0.25, 0.25, 0.35), 1.5, 2400, 0, 0.6));
    v.wet(0.4);
    return 0.7;
  },
  shotgun(v) {
    const k = rnd(0.95, 1.05);
    v.noise(0, 0.25, v.filter('lowpass', 5000 * k, v.drive(2.4, v.env(0, 0.4, 0.001, 0.18)), 0.7, 500, 0, 0.2));
    thump(v, 0, 130 * k, 34, 0.75, 0.2);
    // Pump rack
    v.noise(0.28, 0.04, v.filter('bandpass', 1800, v.env(0.28, 0.12, 0.001, 0.03), 5));
    v.noise(0.36, 0.04, v.filter('bandpass', 1300, v.env(0.36, 0.12, 0.001, 0.03), 5));
    v.wet(0.15);
    return 0.45;
  },
  smg(v) {
    const k = rnd(0.92, 1.08);
    v.noise(0, 0.07, v.filter('bandpass', 2600 * k, v.drive(1.6, v.env(0, 0.26, 0.001, 0.05)), 1));
    thump(v, 0, 210 * k, 70, 0.22, 0.05);
    return 0.1;
  },
  flamer(v) {
    v.noise(0, 0.18, v.filter('bandpass', 700, v.env(0, 0.5, 0.03, 0.14), 0.7, 1200, 0, 0.15), 0.6);
    return 0.2;
  },
  launch(v) {
    thump(v, 0, 160, 60, 0.55, 0.12);
    v.noise(0, 0.1, v.filter('lowpass', 1200, v.env(0, 0.25, 0.002, 0.08)));
    return 0.18;
  },
  boom(v) {
    v.noise(0, 1, v.filter('lowpass', 2400, v.drive(2.6, v.env(0, 0.6, 0.003, 0.9)), 0.8, 120, 0, 0.9));
    thump(v, 0, 85, 26, 0.7, 0.6);
    v.wet(0.6);
    return 1.1;
  },
  dash(v) {
    v.noise(0, 0.2, v.filter('bandpass', 600, v.env(0, 0.4, 0.02, 0.16), 1.6, 2600, 0, 0.18));
    return 0.22;
  },
  equip(v) {
    for (const [at, f] of [[0, 900], [0.07, 1400]] as const)
      v.noise(at, 0.04, v.filter('bandpass', f, v.env(at, 0.95, 0.001, 0.035), 6));
    v.osc('triangle', 660, 990, 0.1, 0.12, v.env(0.1, 0.2, 0.005, 0.11));
    return 0.25;
  },
  burst(v) {
    // Wet pop, then a fizzing hiss
    thump(v, 0, 120, 40, 0.7, 0.18);
    v.noise(0, 0.12, v.filter('lowpass', 1800, v.env(0, 0.55, 0.002, 0.1), 2, 300, 0, 0.1));
    v.noise(0.05, 0.9, v.filter('highpass', 2500, v.env(0.05, 0.12, 0.05, 0.8)));
    v.wet(0.3);
    return 1;
  },
  glass(v) {
    // Shatter, then the fire catching
    for (let i = 0; i < 4; i++) {
      const f = rnd(3000, 6000), at = i * 0.015;
      v.osc('triangle', f, f * 0.8, at, 0.08, v.env(at, 0.09, 0.001, 0.07));
    }
    v.noise(0, 0.08, v.filter('highpass', 3000, v.env(0, 0.3, 0.001, 0.07)));
    v.noise(0.04, 0.7, v.filter('bandpass', 300, v.env(0.04, 0.45, 0.06, 0.6), 0.8, 1400, 0.04, 0.4));
    v.wet(0.25);
    return 0.8;
  },
  nova(v) {
    v.noise(0, 0.5, v.filter('bandpass', 400, v.env(0, 0.5, 0.02, 0.45), 2, 2600, 0, 0.4));
    v.osc('sawtooth', 220, 70, 0, 0.45, v.filter('lowpass', 1200, v.env(0, 0.25, 0.01, 0.4)));
    v.wet(0.4);
    return 0.6;
  },
  split(v) {
    thump(v, 0, 90, 30, 0.8, 0.4);
    v.noise(0, 0.5, v.filter('lowpass', 1400, v.drive(2, v.env(0, 0.5, 0.01, 0.45)), 2, 200, 0, 0.45));
    const f = v.filter('bandpass', 900, v.env(0.03, 0.25, 0.05, 0.5), 5);
    v.osc('sawtooth', 300, 120, 0.03, 0.55, f);
    v.wet(0.5);
    return 0.8;
  },
  roar(v) {
    // Phase change: a long, distorted bellow over a sub drop
    thump(v, 0, 70, 24, 1, 1);
    for (const [f, q] of [[380, 4], [760, 6]] as const) {
      const bp = v.filter('bandpass', f, v.drive(3.5, v.env(0, 0.45, 0.15, 1.4)), q);
      const o = v.osc('sawtooth', 110, 60, 0, 1.6, bp);
      o.frequency.linearRampToValueAtTime(160, v.t + 0.4);
    }
    v.wet(0.8);
    return 1.8;
  },
  win(v) {
    [[261.6, 0], [329.6, 0.12], [392, 0.24], [523.3, 0.36], [659.3, 0.36], [784, 0.36]].forEach(([f, at]) => {
      v.osc('triangle', f, f, at, 1.6, v.env(at, 0.16, 0.02, 1.5));
      v.osc('sawtooth', f, f, at, 1.2, v.filter('lowpass', 1200, v.env(at, 0.03, 0.05, 1.1)));
    });
    v.wet(0.6);
    return 2.1;
  },
  lose(v) {
    [[392, 0], [311.1, 0.25], [261.6, 0.5], [196, 0.75]].forEach(([f, at]) => {
      v.osc('triangle', f, f * 0.97, at, 0.9, v.filter('lowpass', 1400, v.env(at, 0.2, 0.02, 0.85)));
    });
    thump(v, 0.75, 80, 30, 0.6, 0.8);
    v.wet(0.6);
    return 1.8;
  },
};
