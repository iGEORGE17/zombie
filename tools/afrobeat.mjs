/**
 * Original Afrobeat-style loops for the game, synthesised from scratch (no samples, no borrowed melodies):
 * a Tony-Allen-inspired drum groove, shekere, congas and bell, a syncopated bass ostinato, two interlocking
 * rhythm guitars, Farfisa-style organ and a horn section (trumpet + tenor an octave down).
 *
 *   node tools/afrobeat.mjs [menu|run|run2]   → src/assets/audio/{name}-afro.mp3 (needs ffmpeg)
 *
 * Each track is rendered exactly N bars long with the reverb/decay tails wrapped round to the start, so it
 * loops without a seam. Deterministic: the same seed renders the same file.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SR = 44100;
const OUT = new URL('../src/assets/audio/', import.meta.url).pathname;

// ---------- utilities ----------

let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const noise = () => rnd() * 2 - 1;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const m = (name) => { const [, n, o] = name.match(/^([A-G]#?)(-?\d)$/); return NOTE[n] + (Number(o) + 1) * 12; };

/** One-pole lowpass over an array, in place. */
function lowpass(a, cutoff) {
  const k = 1 - Math.exp((-2 * Math.PI * cutoff) / SR);
  let y = 0;
  for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] = y; }
  return a;
}
function highpass(a, cutoff) {
  const lp = lowpass(Float32Array.from(a), cutoff);
  for (let i = 0; i < a.length; i++) a[i] -= lp[i];
  return a;
}

// ---------- instruments (each returns a mono Float32Array) ----------

function kick(vel = 1) {
  const n = Math.floor(SR * 0.4), a = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, f = 46 + 80 * Math.exp(-t * 30);
    ph += (2 * Math.PI * f) / SR;
    a[i] = (Math.sin(ph) * Math.exp(-t * 7.5) + noise() * Math.exp(-t * 500) * 0.25) * vel;
  }
  return a;
}
function snare(vel = 1) {
  const n = Math.floor(SR * 0.25), a = new Float32Array(n), nz = new Float32Array(n);
  for (let i = 0; i < n; i++) nz[i] = noise();
  highpass(nz, 1200); lowpass(nz, 7000);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    a[i] = (Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 28) * 0.45 + nz[i] * Math.exp(-t * 20) * 0.8) * vel;
  }
  return a;
}
function hat(open = false, vel = 1) {
  const n = Math.floor(SR * (open ? 0.3 : 0.06)), a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = noise();
  highpass(a, 7000);
  for (let i = 0; i < n; i++) a[i] *= Math.exp(-(i / SR) * (open ? 11 : 70)) * vel * 0.55;
  return a;
}
function shekere(vel = 1) {
  const n = Math.floor(SR * 0.09), a = new Float32Array(n);
  for (let i = 0; i < n; i++) a[i] = noise();
  highpass(a, 3500); lowpass(a, 9000);
  for (let i = 0; i < n; i++) { const t = i / SR; a[i] *= Math.min(1, t / 0.006) * Math.exp(-t * 38) * vel * 0.7; }
  return a;
}
function conga(f, vel = 1, slap = false) {
  const n = Math.floor(SR * 0.3), a = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR, ff = f * (1 + 0.45 * Math.exp(-t * 45));
    ph += (2 * Math.PI * ff) / SR;
    a[i] = (Math.sin(ph) * Math.exp(-t * (slap ? 26 : 13)) + noise() * Math.exp(-t * (slap ? 90 : 160)) * (slap ? 0.5 : 0.18)) * vel;
  }
  return a;
}
function bell(vel = 1) {
  const n = Math.floor(SR * 0.22), a = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR, sq = (f) => (Math.sin(2 * Math.PI * f * t) > 0 ? 1 : -1);
    a[i] = (sq(560) * 0.6 + sq(845) * 0.4) * Math.exp(-t * 16) * vel;
  }
  return lowpass(highpass(a, 400), 3000);
}
function bass(f, dur, vel = 1) {
  const n = Math.floor(SR * (dur + 0.06)), a = new Float32Array(n);
  let cut = 900;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = Math.sin(2 * Math.PI * f * t) * 0.9;
    for (let k = 2; k <= 6; k++) s += (Math.sin(2 * Math.PI * f * k * t) / k) * 0.55;
    const env = Math.min(1, t / 0.004) * (t < dur ? Math.exp(-t * 2.2) : Math.exp(-dur * 2.2) * Math.exp(-(t - dur) * 60));
    a[i] = s * env * vel;
  }
  // Pluck: bright at the attack, closing quickly
  const out = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) {
    cut = 260 + 1400 * Math.exp(-(i / SR) * 18);
    const k = 1 - Math.exp((-2 * Math.PI * cut) / SR);
    y += k * (a[i] - y); out[i] = y;
  }
  return out;
}
/** Karplus-Strong guitar. `mute`: palm-muted chop (short, dull). */
function guitar(f, dur, vel = 1, mute = true) {
  const n = Math.floor(SR * (dur + 0.05)), a = new Float32Array(n);
  const N = Math.max(2, Math.round(SR / f)), line = new Float32Array(N);
  for (let i = 0; i < N; i++) line[i] = noise();
  lowpass(line, mute ? 2600 : 4200);
  const damp = mute ? 0.965 : 0.994;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    const cur = line[idx], next = line[(idx + 1) % N];
    line[idx] = 0.5 * (cur + next) * damp;
    idx = (idx + 1) % N;
    const t = i / SR;
    a[i] = cur * vel * (t < dur ? 1 : Math.exp(-(t - dur) * 80));
  }
  return highpass(a, 180);
}
/** Combo organ: drawbar-ish harmonics, a little vibrato, soft keyclick. */
function organ(freqs, dur, vel = 1) {
  const n = Math.floor(SR * (dur + 0.08)), a = new Float32Array(n);
  for (const f of freqs) {
    let ph = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR, vib = 1 + Math.sin(2 * Math.PI * 6 * t) * 0.0035;
      ph += (2 * Math.PI * f * vib) / SR;
      const s = Math.sin(ph) + 0.5 * Math.sin(2 * ph) + 0.3 * Math.sin(3 * ph) + 0.18 * Math.sin(4 * ph) + 0.1 * Math.sin(6 * ph);
      const env = Math.min(1, t / 0.008) * (t < dur ? 1 : Math.exp(-(t - dur) * 40));
      a[i] += s * env * vel * 0.18;
    }
  }
  return a;
}
/** Brass: additive saw whose upper harmonics open with the attack, a scoop into pitch, late vibrato. */
function horn(f, dur, vel = 1, bright = 1) {
  const n = Math.floor(SR * (dur + 0.1)), a = new Float32Array(n);
  const phs = new Float64Array(14);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const att = Math.min(1, t / 0.045);
    const scoop = 1 - 0.018 * Math.exp(-t * 40);
    const vib = 1 + (t > 0.18 ? Math.sin(2 * Math.PI * 5.5 * t) * 0.006 : 0);
    let s = 0;
    for (let k = 1; k <= 13; k++) {
      phs[k] += (2 * Math.PI * f * k * scoop * vib) / SR;
      s += (Math.sin(phs[k]) / k) * Math.exp(-k * (1.25 - att) * 0.5 / bright);
    }
    const env = att * (t < dur ? 1 - 0.15 * Math.min(1, t / 0.4) : 0.85 * Math.exp(-(t - dur) * 30));
    a[i] = s * env * vel * 0.32;
  }
  return lowpass(a, 6500 * bright);
}

// ---------- mixing ----------

class Mix {
  constructor(seconds, loopLen) {
    this.loop = Math.floor(loopLen * SR);
    const n = Math.floor(seconds * SR);
    this.L = new Float32Array(n); this.R = new Float32Array(n); this.send = new Float32Array(n);
  }
  /** Place a mono sound at `t` seconds, panned -1..1, with some sent to the reverb. */
  add(t, s, gain = 1, pan = 0, rev = 0.1) {
    const o = Math.floor(t * SR), gl = gain * Math.cos(((pan + 1) * Math.PI) / 4), gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < s.length && o + i < this.L.length; i++) {
      this.L[o + i] += s[i] * gl; this.R[o + i] += s[i] * gr; this.send[o + i] += s[i] * gain * rev;
    }
  }
  /** Schroeder reverb on the send, then wrap everything past the loop end back onto the start. */
  finish(wet = 0.22) {
    const n = this.L.length, send = this.send;
    const comb = (d, fb) => { const buf = new Float32Array(d), out = new Float32Array(n); let j = 0, y = 0;
      for (let i = 0; i < n; i++) { const o = buf[j]; y = o * 0.8 + y * 0.2; buf[j] = send[i] + y * fb; out[i] = o; j = (j + 1) % d; } return out; };
    const allpass = (x, d, g) => { const buf = new Float32Array(d), out = new Float32Array(n); let j = 0;
      for (let i = 0; i < n; i++) { const b = buf[j], y = -g * x[i] + b; buf[j] = x[i] + g * y; out[i] = y; j = (j + 1) % d; } return out; };
    const left = [1116, 1188, 1277, 1356].map((d) => comb(d, 0.8)), right = [1139, 1211, 1300, 1379].map((d) => comb(d, 0.8));
    const sum = (cs) => { const o = new Float32Array(n); for (const c of cs) for (let i = 0; i < n; i++) o[i] += c[i] / cs.length; return o; };
    const rl = allpass(allpass(sum(left), 556, 0.5), 441, 0.5), rr = allpass(allpass(sum(right), 579, 0.5), 464, 0.5);
    for (let i = 0; i < n; i++) { this.L[i] += rl[i] * wet; this.R[i] += rr[i] * wet; }
    const L = this.L.slice(0, this.loop), R = this.R.slice(0, this.loop);
    for (let i = this.loop; i < n; i++) { L[(i - this.loop) % this.loop] += this.L[i]; R[(i - this.loop) % this.loop] += this.R[i]; }
    // Gentle bus saturation
    for (let i = 0; i < L.length; i++) { L[i] = Math.tanh(L[i] * 0.9); R[i] = Math.tanh(R[i] * 0.9); }
    return { L, R };
  }
}

function wav(path, L, R) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = 0.95 / Math.max(peak, 1e-6);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), 46 + i * 4);
  }
  writeFileSync(path, buf);
}

// ---------- the arrangement ----------

/**
 * A 16th-note grid. `patterns` strings use 'x' (accent), 'o' (normal), '.' (ghost/soft), '-' (rest).
 * Everything here (riffs, bass line, voicings) is written for this game.
 */
function track(o) {
  seed = o.seed;
  const step = 60 / o.bpm / 4, bar = step * 16, loopLen = bar * o.bars;
  const mix = new Mix(loopLen + 3, loopLen);
  const vel = (c) => (c === 'x' ? 1 : c === 'o' ? 0.7 : c === '.' ? 0.35 : 0);
  const hum = () => (rnd() - 0.5) * 0.006; // a few ms of human timing
  const root = m(o.key);

  for (let b = 0; b < o.bars; b++) {
    const t0 = b * bar, sec = o.section(b), chord = o.chords[Math.floor(b / 2) % o.chords.length];
    const r = root + chord; // chord root (semitones above the key)
    const fill = (b + 1) % 8 === 0;

    // Drums
    const P = sec.drums;
    for (let s = 0; s < 16; s++) {
      const t = t0 + s * step + hum();
      if (vel(P.kick[s])) mix.add(t, kick(vel(P.kick[s])), 0.95, 0, 0.02);
      const sn = fill && s >= 12 ? 'o' : P.snare[s];
      if (vel(sn)) mix.add(t, snare(vel(sn)), 0.42, 0.05, 0.12);
      if (vel(P.hat[s])) mix.add(t, hat(P.hat[s] === 'x' && s % 4 === 2, vel(P.hat[s])), 0.3, 0.3, 0.05);
      if (sec.perc) {
        if (vel(P.shek[s])) mix.add(t, shekere(vel(P.shek[s])), 0.35, -0.45, 0.08);
        if (vel(P.conga[s])) mix.add(t, conga(s % 3 === 0 ? 205 : 290, vel(P.conga[s]), P.conga[s] === 'x'), 0.32, 0.55, 0.1);
        if (vel(P.bell[s])) mix.add(t, bell(vel(P.bell[s])), 0.12, -0.25, 0.1);
      }
    }

    // Bass ostinato (semitones over the chord root), two variants alternating by bar
    const line = o.bass[b % 2];
    for (const [s, semi, len, v = 1] of line) mix.add(t0 + s * step + hum(), bass(hz(r - 12 + semi), len * step * 0.9, v), 0.75, 0, 0.03);

    // Guitar 1: tenor scratch, muted single notes high up; guitar 2: offbeat chord chops
    if (sec.gtr) {
      for (let s = 0; s < 16; s++) {
        const c = o.scratch[s];
        if (!vel(c)) continue;
        const note = r + 12 + (s % 4 === 0 ? 7 : s % 4 === 2 ? 10 : 12);
        mix.add(t0 + s * step + hum(), guitar(hz(note), step * 0.7, vel(c)), 0.42, -0.6, 0.06);
      }
      for (const s of [2, 6, 10, 14]) {
        for (const iv of [3, 10]) mix.add(t0 + s * step + hum(), guitar(hz(r + 12 + iv), step * 1.2, 0.7, true), 0.28, 0.65, 0.12);
      }
    }

    // Organ: soft pad, or stabs on the 'and' of 2 and 4
    if (sec.organ === 'pad') mix.add(t0, organ([r + 3, r + 7, r + 10, r + 14].map(hz), bar * 0.96, 0.7), 0.4, 0.2, 0.25);
    if (sec.organ === 'stab') for (const s of [6, 14]) mix.add(t0 + s * step, organ([r + 3, r + 7, r + 10].map(hz), step * 1.5, 1), 0.55, 0.2, 0.2);

    // Horns: two-bar riffs, trumpet with a tenor an octave below
    if (sec.horns) {
      const riff = o.riffs[sec.horns - 1][b % 2];
      for (const [s, semi, len] of riff) {
        const t = t0 + s * step + hum(), d = len * step * 0.92;
        mix.add(t, horn(hz(root + 12 + semi), d, 0.9, 1), 0.5, 0.25, 0.22);
        mix.add(t + 0.004, horn(hz(root + semi), d, 0.8, 0.8), 0.45, -0.2, 0.22);
      }
    }
  }
  return mix.finish();
}

// Shared drum patterns (16 steps)
const GROOVE = {
  kick:  'x--x--o---x--o--',
  snare: '..-.x..o.-..x.o.',
  hat:   'o-x-o-x-o-x-o-x-',
  shek:  'xooxooxooxoooxoo',
  conga: '--o-x--o--o-x-o-',
  bell:  'x-x--x-x-x--x---',
};
const LIGHT = { ...GROOVE, kick: 'x-----o---x-----', snare: '--------x-------', hat: 'o---o---o---o---' };
const SCRATCH = 'x.ox.o.xo.xo.x.o';

// Bass lines: [step, semitones over chord root, length in steps, velocity]
const BASS_A = [[[0, 0, 2], [3, 12, 1, 0.7], [6, 3, 1], [7, 5, 1], [10, 7, 2], [13, 10, 1, 0.8], [14, 7, 1, 0.7]],
                [[0, 0, 2], [3, 3, 1, 0.8], [6, 5, 2], [8, 7, 1], [10, 10, 1], [11, 12, 1, 0.8], [12, 10, 1, 0.7], [14, 7, 2]]];
const BASS_SLOW = [[[0, 0, 4], [6, 7, 2, 0.8], [10, 10, 2], [14, 7, 2, 0.7]], [[0, 0, 4], [6, 3, 2, 0.8], [8, 5, 2], [12, 7, 4, 0.8]]];

// Horn riffs (semitones over the key root, an octave up): call, then answer
const RIFF_1 = [[[0, 7, 2], [2, 10, 2], [4, 12, 4], [10, 10, 2], [12, 7, 2], [14, 5, 2]], [[0, 3, 6], [8, 5, 2], [10, 7, 6]]];
const RIFF_2 = [[[0, 12, 2], [2, 12, 1], [3, 10, 1], [4, 7, 4], [8, 5, 2], [10, 7, 2], [12, 3, 4]], [[0, 0, 8], [8, 3, 2], [10, 5, 2], [12, 7, 4]]];
const SWELL = [[[0, 7, 14]], [[0, 3, 8], [8, 5, 8]]];

const TRACKS = {
  // Title screen: sparse and moody, drums light, long horn swells halfway
  menu: () => track({
    seed: 7, bpm: 100, bars: 16, key: 'D3', chords: [0, 5], bass: BASS_SLOW, scratch: 'x---o---x---o-o-', riffs: [SWELL],
    section: (b) => ({ drums: LIGHT, perc: b >= 4, gtr: b >= 2, organ: 'pad', horns: b >= 8 && b < 12 ? 1 : 0 }),
  }),
  // Stages 1–3: the full groove, horn calls every other phrase, organ stabs in between
  run: () => track({
    seed: 11, bpm: 112, bars: 32, key: 'E3', chords: [0, 5], bass: BASS_A, scratch: SCRATCH, riffs: [RIFF_1, RIFF_2],
    section: (b) => ({
      drums: b < 2 ? LIGHT : GROOVE, perc: b >= 2, gtr: true,
      organ: b % 8 < 4 ? 'pad' : 'stab',
      horns: b >= 4 && b % 8 >= 4 ? (b >= 16 ? 2 : 1) : 0,
    }),
  }),
  // Stages 4–5: faster and darker, horns most of the way
  run2: () => track({
    seed: 23, bpm: 124, bars: 32, key: 'C#3', chords: [0, 0, 5, 3], bass: BASS_A, scratch: SCRATCH, riffs: [RIFF_2, RIFF_1],
    section: (b) => ({ drums: GROOVE, perc: true, gtr: true, organ: b % 4 < 2 ? 'stab' : 'pad', horns: b % 8 >= 2 ? (b % 16 < 8 ? 1 : 2) : 0 }),
  }),
};

const which = process.argv[2] ? [process.argv[2]] : Object.keys(TRACKS);
const dir = mkdtempSync(join(tmpdir(), 'afro-'));
try {
  for (const name of which) {
    const t0 = Date.now();
    const { L, R } = TRACKS[name]();
    const w = join(dir, `${name}.wav`), out = join(OUT, `${name}-afro.mp3`);
    wav(w, L, R);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', w, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '128k', out]);
    console.log(`✓ ${out} (${(L.length / SR).toFixed(1)} s, ${((Date.now() - t0) / 1000).toFixed(1)} s to render)`);
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
