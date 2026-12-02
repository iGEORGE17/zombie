/**
 * Three looping CC0 tracks (credits in docs/crazygames.md):
 *   menu: "EmptyCity: Background Music" by yd, https://opengameart.org/content/emptycity-background-music
 *   run:  "Bio-Hazard (Menu/Stage)" by Centurion_of_war, https://opengameart.org/content/bio-hazard-menustage
 *   run2: "The Plague" by Indieteur, https://opengameart.org/content/the-plague (Stages 4–5)
 * Crossfades between them, muffles under the pause screen, swells in boss fights, ducks under stingers.
 */
import menuUrl from '../assets/audio/menu-emptycity.mp3';
import runUrl from '../assets/audio/run-biohazard.mp3';
import run2Url from '../assets/audio/run2-plague.mp3';
import { safely } from '../core/guard';
import { engine } from './engine';

export type Track = 'menu' | 'run' | 'run2';
const URLS: Record<Track, string> = { menu: menuUrl, run: runUrl, run2: run2Url };
const FADE = 1.2;

interface Playing { track: Track; src: AudioBufferSourceNode; gain: GainNode }

const buffers: Partial<Record<Track, AudioBuffer>> = {};
let loading: Promise<void> | null = null;
let current: Playing | null = null;
let wanted: Track | null = null;
let level = 0.8;
let tone: BiquadFilterNode | null = null;
let duckGain: GainNode | null = null;

function graph(ctx: AudioContext) {
  if (tone && duckGain) return { tone, duckGain };
  tone = ctx.createBiquadFilter();
  tone.type = 'lowpass'; tone.frequency.value = 18000; tone.Q.value = 0.5;
  duckGain = ctx.createGain();
  tone.connect(duckGain).connect(engine.music);
  return { tone, duckGain };
}

async function decode(ctx: AudioContext, url: string): Promise<AudioBuffer | undefined> {
  try {
    const data = await (await fetch(url)).arrayBuffer();
    // Callback form as well: older Safari only supports that.
    return await new Promise<AudioBuffer>((resolve, reject) => {
      const p = ctx.decodeAudioData(data, resolve, reject);
      if (p) p.then(resolve, reject);
    });
  } catch (e) {
    console.warn('[music] could not load', url, e);
    return undefined;
  }
}

function load(ctx: AudioContext) {
  // Menu first so it can start while the run tracks are still downloading; then whichever is wanted.
  loading ??= (async () => {
    const first = wanted && wanted !== 'menu' ? wanted : 'run';
    const order: Track[] = ['menu', first, ...(['run', 'run2'] as Track[]).filter((t) => t !== first)];
    for (const t of order) {
      buffers[t] = await decode(ctx, URLS[t]);
      if (wanted) start(wanted);
    }
  })();
}

function start(track: Track) {
  const ctx = engine.ctx, buf = buffers[track];
  if (!ctx || !buf || current?.track === track) return;
  const { tone } = graph(ctx);
  stopCurrent();
  const src = ctx.createBufferSource();
  src.buffer = buf; src.loop = true;
  const gain = ctx.createGain(), t = ctx.currentTime;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(level, t + FADE);
  src.connect(gain).connect(tone);
  src.start(t);
  current = { track, src, gain };
}

function stopCurrent() {
  const ctx = engine.ctx;
  if (!ctx || !current) return;
  const { src, gain } = current, t = ctx.currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + FADE * 0.7);
  src.stop(t + FADE * 0.7 + 0.05);
  current = null;
}

/** The public calls below never throw: music is decoration and must not take the game down. */
export const music = {
  /** Switch tracks (null for silence). Safe to call every state change; repeats are ignored. */
  play(track: Track | null) {
    wanted = track;
    engine.onReady((ctx) => safely('music', () => {
      load(ctx);
      if (wanted === null) stopCurrent();
      else start(wanted);
    }));
  },

  /** 0..1 loudness of the current track: calmer while exploring, full in boss fights. */
  setLevel(v: number) {
    if (Math.abs(v - level) < 0.01) return;
    level = v;
    const ctx = engine.ctx;
    if (ctx && current) safely('music level', () => current?.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.6));
  },

  /** Muffle (pause screen, ads) or open up the music. */
  setMuffled(on: boolean) {
    const ctx = engine.ctx;
    if (!ctx) return;
    safely('music muffle', () => graph(ctx).tone.frequency.setTargetAtTime(on ? 650 : 18000, ctx.currentTime, 0.15));
  },

  /** Briefly dip the music under a stinger. */
  duck(amount = 0.35, seconds = 1.2) {
    const ctx = engine.ctx;
    if (!ctx) return;
    safely('music duck', () => {
      const g = graph(ctx).duckGain.gain, t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(amount, t + 0.08);
      g.setTargetAtTime(1, t + seconds, 0.4);
    });
  },
};
