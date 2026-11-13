/**
 * One AudioContext with three buses: sfx (dry + reverb send), music, master.
 *
 * - Created on the first user gesture (browsers, and iOS in particular, only start audio from a gesture).
 * - Silent while the platform asks for mute (CrazyGames `muteAudio`, midgame ads), while the tab is
 *   hidden, and per the player's own music / sound toggles.
 * - Every call is a no-op until the context exists, so nothing here can break the game.
 */
import { platform } from '../platform/crazygames';

type AC = typeof AudioContext;

export class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfx!: GainNode;
  music!: GainNode;
  /** Shared send to a short generated reverb (stingers, screams, chimes). */
  verb!: GainNode;
  noise!: AudioBuffer;

  sfxOn = true;
  musicOn = true;
  private hidden = false;
  private readyFns: ((ctx: AudioContext) => void)[] = [];

  constructor() {
    platform.onMuteChange(() => this.apply());
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => this.setHidden(document.hidden));
      const unlock = () => this.unlock();
      for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) addEventListener(ev, unlock, { capture: true });
    }
  }

  /** Run `fn` once the context exists (immediately if it already does). */
  onReady(fn: (ctx: AudioContext) => void) {
    if (this.ctx) fn(this.ctx);
    else this.readyFns.push(fn);
  }

  unlock() {
    if (!this.ctx) this.create();
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && !this.hidden) ctx.resume().catch(() => {});
  }

  private create() {
    const Ctor: AC | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AC }).webkitAudioContext;
    if (!Ctor) return;
    let ctx: AudioContext;
    try { ctx = new Ctor(); } catch { return; }
    this.ctx = ctx;

    this.master = ctx.createGain();
    const comp = ctx.createDynamicsCompressor(); // glue + keeps a horde of sounds from clipping
    comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp).connect(ctx.destination);

    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.master);

    // White noise source shared by every percussive sound.
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Small generated room: decaying stereo noise impulse.
    const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 1.6), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / ch.length, 3.2);
    }
    const conv = ctx.createConvolver();
    conv.buffer = ir;
    this.verb = ctx.createGain();
    this.verb.gain.value = 0.45;
    this.verb.connect(conv).connect(this.sfx);

    this.apply(true);
    for (const fn of this.readyFns.splice(0)) fn(ctx);
  }

  setHidden(hidden: boolean) {
    this.hidden = hidden;
    const ctx = this.ctx;
    if (!ctx) return;
    if (hidden) ctx.suspend().catch(() => {});
    else ctx.resume().catch(() => {});
  }

  setSfx(on: boolean) { this.sfxOn = on; this.apply(); }
  setMusic(on: boolean) { this.musicOn = on; this.apply(); }

  /** Push the current mute state into the bus gains (short ramps, no clicks). */
  apply(instant = false) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, k = instant ? 0.001 : 0.08;
    this.master.gain.setTargetAtTime(platform.muted ? 0 : 1, t, k);
    this.sfx.gain.setTargetAtTime(this.sfxOn ? 0.9 : 0, t, k);
    this.music.gain.setTargetAtTime(this.musicOn ? 0.8 : 0, t, k);
  }

  get now() { return this.ctx?.currentTime ?? 0; }
  get live() { return !!this.ctx && this.ctx.state === 'running' && !platform.muted; }
}

export const engine = new AudioEngine();
