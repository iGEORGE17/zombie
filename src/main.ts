import '@fontsource/saira-stencil-one/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './styles.css';
import { soundFrame } from './audio/director';
import { engine } from './audio/engine';
import { music } from './audio/music';
import { play, setRain } from './audio/sfx';
import { DIFFICULTY, MH, MW, T, isBoss } from './config';
import { $ } from './core/dom';
import { safely } from './core/guard';
import { reducedMotion } from './core/env';
import { UPGRADES, type UpgradeId, bank, buy, canBuyAny, scrapFor } from './game/kit';
import { runResult } from './game/score';
import { newGame } from './game/state';
import type { Game, Hooks } from './game/types';
import { update } from './game/update';
import { Input } from './input/input';
import { attachKeyboard } from './input/keyboard';
import { attachPointer } from './input/pointer';
import { attachTouch } from './input/touch';
import { platform } from './platform/crazygames';
import { measureView, render } from './render/renderer';
import { Renderer3D, webglAvailable } from './render3d/renderer3d';
import { attachLook, lockPointer, unlockPointer } from './input/look';
import {
  getRecord, isUnlocked, loadAimMode, loadAudio, loadCleared, loadDifficulty, loadRecords, loadStage, loadView, markCleared,
  loadKit, recordKey, saveAimMode, saveAudio, saveDifficulty, saveKit, saveRun, saveStage, saveView, syncProgress,
} from './save/prefs';
import { STAGES, type StageDef, nextStage, stageById } from './stages';
import { Hud } from './ui/hud';
import { Radio } from './ui/radio';
import {
  STAGE_CARD_MS, fadeThrough, mountDifficultyPicker, mountStagePicker, renderKit, setToggle, showEnd, showEndBank, showScreen,
  showStageBrief, showStageCard,
  showStarTotal, stepStage,
} from './ui/screens';
import { type Level, makeLevel } from './world/level';

/** Row index of each upgrade on the upgrades screen. */
const UPGRADES_INDEX = Object.fromEntries(UPGRADES.map((u, i) => [u.id, i])) as Record<UpgradeId, number>;

/** `ready`: a first-time visitor's run, live on screen but frozen until their first input. */
type State = 'menu' | 'ready' | 'play' | 'pause' | 'end';

/** Drop focus from whatever button started or resumed play, so Space shoots instead of pressing it again. */
const releaseFocus = () => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); };

const canvas = $<HTMLCanvasElement>('cv');
const ctx = canvas.getContext('2d')!;
const glCanvas = $<HTMLCanvasElement>('gl');
const mctx = $<HTMLCanvasElement>('mm').getContext('2d')!;
const startBtn = $<HTMLButtonElement>('startBtn');
const againBtn = $<HTMLButtonElement>('againBtn');
const nextBtn = $<HTMLButtonElement>('nextBtn');
const hud = new Hud();
const radio = new Radio($('radio'));
const input = new Input();
input.aimMode = loadAimMode();

let state: State = 'menu';
let difficulty = loadDifficulty();
let stage: StageDef = loadStage();
let view = measureView(canvas);
let game: Game;

/**
 * 3D unless WebGL2 is missing, it fails to start, its context is lost, or `?r=2d` asks for the original
 * flat renderer. The 2D canvas stays on top either way (in 3D it carries text, the reticle and screen effects).
 */
let r3d: Renderer3D | null = null;
function fallback2d() {
  r3d = null;
  glCanvas.hidden = true;
  if (game) { delete game.cam.proj; delete game.cam.yaw; }
  applyView(); // the flat renderer has no behind view
}

/** Camera: behind the survivor (mouse-look) or overhead. Behind needs the 3D renderer. */
let viewMode = loadView();
function applyView() {
  input.behind = viewMode === 'behind' && !!r3d;
  document.body.classList.toggle('behind', input.behind);
  const label = viewMode === 'behind' ? 'Behind' : 'Overhead';
  $('viewBtn').textContent = `View: ${label}`;
  $('pViewBtn').textContent = label;
  for (const id of ['viewBtn', 'pViewBtn']) $(id).hidden = !r3d;
  if (!input.behind) unlockPointer();
}
function toggleView() {
  viewMode = viewMode === 'behind' ? 'overhead' : 'behind';
  saveView(viewMode);
  applyView();
  if (game) game.cam.ready = false;
  if (state === 'pause') hud.reset(game, input.touchMode, input.behind); // show the controls for this view
}
/** Behind view on a mouse: hold the pointer for mouse-look (call from a click or key press). */
const wantLock = () => input.behind && !input.touchMode;
try {
  const ask = new URLSearchParams(location.search).get('r');
  if (ask !== '2d' && webglAvailable()) {
    r3d = new Renderer3D(glCanvas, ask === 'low' || (ask !== 'high' && matchMedia('(pointer:coarse)').matches) ? 'low' : 'high', fallback2d);
    r3d.auto = ask !== 'high' && ask !== 'low'; // a tier asked for by URL stays put
  }
} catch (e) {
  console.warn('[3D] unavailable, using 2D', e);
  r3d = null;
}
glCanvas.hidden = !r3d;
let audio = loadAudio();

/** Each stage's city is generated and painted once, on first use. */
const levels = new Map<StageDef, Level>();
const levelFor = (s: StageDef) => {
  let l = levels.get(s);
  if (!l) { l = makeLevel(s); levels.set(s, l); }
  return l;
};

const hooks: Hooks = {
  // Pickups already show a floating "+24 AMMO" over the player; keep the radio for story and orders.
  radio: (who, text, cls) => { if (who !== 'Pickup') radio.push(who, text, cls); },
  objective: (text) => hud.objective(text),
  end: (reason) => {
    state = 'end';
    unlockPointer();
    input.reset();
    platform.gameplayStop();
    const r = runResult(game, reason);
    const prev = getRecord(game.stage.id, difficulty);
    saveRun(game.stage.id, difficulty, { score: r.total, time: r.win ? game.t : null, stars: r.stars });
    // Every run pays scrap, win or lose (double on the first run of the day).
    const paid = bank(loadKit(), scrapFor(game, r));
    saveKit(paid.save);
    const pay = { gained: paid.gained, daily: paid.daily, bank: paid.save.scrap, canBuy: canBuyAny(paid.save) };
    if (reason === 'win') {
      platform.happytime();
      markCleared(game.stage.id);
      play('win');
    } else play('lose');
    refreshStagePicker();
    music.play('menu');
    setRain(false);
    // Let the last hit land before the card comes up.
    setTimeout(() => { if (state === 'end') showEnd(game, reason, r, prev, pay); }, reason === 'win' ? 500 : 900);
  },
};

function freshGame(): Game {
  radio.clear();
  radio.hold(STAGE_CARD_MS); // the stage intro comes in once the title card has gone
  const g = newGame(levelFor(stage), hooks, { diff: DIFFICULTY[difficulty], kit: loadKit().levels });
  // Start facing the first search zone (north if there is none)
  input.yaw = g.zone ? Math.atan2(g.zone.y - g.p.y, g.zone.x - g.p.x) : -Math.PI / 2;
  return g;
}

/** Menu selection: remember it and show that stage's city behind the menu. */
function selectStage(s: StageDef) {
  stage = s;
  saveStage(s.id);
  showStageBrief(s);
  if (state === 'menu') game = freshGame();
}

function refreshStagePicker() {
  const cleared = loadCleared();
  mountStagePicker({
    selected: stage.id,
    unlocked: (s) => isUnlocked(s, cleared),
    record: (s) => getRecord(s.id, difficulty),
    thumb: (s) => levelFor(s).layers?.mini ?? null,
    onSelect: (id) => selectStage(stageById(id)),
    onPlayable: (ok) => { startBtn.disabled = !ok; startBtn.textContent = ok ? 'Play' : 'Locked'; },
  });
  const records = loadRecords();
  const got = STAGES.reduce((n, s) => n + Object.values(DIFFICULTY).reduce((m, d) => m + (records[recordKey(s.id, d.id)]?.stars ?? 0), 0), 0);
  showStarTotal(got, STAGES.length * Object.keys(DIFFICULTY).length * 3);
  $('kitBadge').hidden = !canBuyAny(loadKit());
}

/** Where the upgrades screen goes back to. */
let kitFrom: 'menu' | 'end' = 'menu';

function openKit(from: 'menu' | 'end') {
  kitFrom = from;
  const draw = () => renderKit(loadKit(), purchase);
  const purchase = (id: UpgradeId) => {
    const next = buy(loadKit(), id);
    if (!next) return;
    saveKit(next);
    play('powerUp');
    draw();
    $<HTMLElement>('kitList').querySelectorAll<HTMLButtonElement>('button')[UPGRADES_INDEX[id]]?.focus({ preventScroll: true });
  };
  draw();
  showScreen('kit');
}

function closeKit() {
  if (kitFrom === 'menu') { refreshStagePicker(); if (state === 'menu') game = freshGame(); showScreen('menu'); return; }
  const k = loadKit();
  showEndBank(k.scrap, canBuyAny(k));
  showScreen('end');
}

function start() {
  fadeThrough(() => {
    game = freshGame();
    go();
  });
}

/** Into play with the current `game`: title card, HUD, music, and the platform's gameplay timer. */
function go() {
  state = 'play';
  showScreen(null);
  showStageCard(stage, game.goal);
  hud.reset(game, input.touchMode, input.behind);
  hitStop = 0;
  releaseFocus();
  if (wantLock()) lockPointer(canvas);
  last = performance.now();
  platform.gameplayStart();
  music.play(stage.music ?? 'run');
  music.setMuffled(false);
  setRain(!!stage.theme.rain);
  play('start');
}

/**
 * A first-time visitor skips the menu: Stage 1 is already on screen behind a "Move to start" prompt,
 * frozen until their first key, click or touch, which starts the run (and unlocks audio).
 */
function firstRun() {
  game = freshGame();
  radio.clear(); // the intro plays when they start
  state = 'ready';
  showScreen('ready');
}

function begin() {
  if (state !== 'ready') return;
  radio.hold(STAGE_CARD_MS);
  radio.push('Command', stage.story.intro);
  go();
}

function toMenu() {
  unlockPointer();
  platform.gameplayStop();
  setRain(false);
  state = 'menu';
  game = freshGame();
  input.reset();
  music.setMuffled(false);
  music.play('menu');
  refreshStagePicker();
  showScreen('menu');
}

/** `byBlur`: the platform already tracks focus, so focus-loss pauses are not reported to the SDK. */
function pause(byBlur = false) {
  if (state !== 'play') return;
  state = 'pause';
  unlockPointer();
  showScreen('pause');
  input.reset();
  music.setMuffled(true);
  setRain(false);
  if (!byBlur) platform.gameplayStop();
}

function resume() {
  if (state !== 'pause') return;
  state = 'play';
  showScreen(null);
  releaseFocus();
  if (wantLock()) lockPointer(canvas);
  music.setMuffled(false);
  setRain(!!game.stage.theme.rain);
  last = performance.now();
  platform.gameplayStart();
}

/** Breaks taken this session. The first one skips the ad, so a new player's first retry is instant. */
let breaks = 0;

/** Between runs is a natural break: show a midgame ad (continues immediately when there is none). */
async function afterBreak(then: () => void) {
  if (breaks++ === 0) { then(); return; }
  againBtn.disabled = nextBtn.disabled = true;
  music.setMuffled(true);
  await platform.midgameAd();
  music.setMuffled(false);
  againBtn.disabled = nextBtn.disabled = false;
  then();
}

const retry = () => afterBreak(start);
function goNext() {
  const next = nextStage(stage);
  if (!next) return;
  afterBreak(() => { selectStage(next); start(); });
}

function setAudio(a: Partial<typeof audio>) {
  audio = { ...audio, ...a };
  saveAudio(audio);
  engine.setSfx(audio.sfx);
  engine.setMusic(audio.music);
  setToggle(['sfxBtn', 'pSfxBtn'], audio.sfx);
  setToggle(['musicBtn', 'pMusicBtn'], audio.music);
}

/** Slow drift around the city behind the title screen. */
function attractFocus(t: number) {
  const s = reducedMotion ? 0 : t;
  return { x: MW * T * (0.5 + 0.28 * Math.sin(s * 0.031)), y: MH * T * (0.5 + 0.26 * Math.sin(s * 0.047 + 1)) };
}

let last = performance.now();
let lastHud = 0;
let hitStop = 0;
let menuT = 0;
/** Dev autopilot recording steps frames by hand instead of on rAF. */
let manualClock = false;

/** Presentation for this frame's simulation events: sound, hit-stop. */
function present(real: number) {
  try {
    soundFrame(game, real);
    for (const e of game.events) {
      if (e.type === 'kill') hitStop = Math.max(hitStop, isBoss(e.kind) ? 0.4 : 0.035);
      if (e.type === 'phase' || e.type === 'split') hitStop = Math.max(hitStop, 0.2);
    }
    const b = game.boss;
    music.setLevel(b.alert && !b.dead ? 1 : 0.72);
  } finally {
    game.events.length = 0; // never let the queue grow if a sound throws
  }
}

function step(real: number) {
  hitStop = Math.max(0, hitStop - real);
  const dt = hitStop > 0 && !reducedMotion ? real * 0.08 : real;
  if (state === 'play') {
    safely('update', () => update(game, input, dt));
    safely('present', () => present(real));
  } else if (state === 'menu') {
    menuT += real;
    game.t += real; // lights flicker and items bob behind the menu
  }
  view.dt = real;
  if (input.behind && state !== 'menu') game.cam.yaw = input.yaw; else delete game.cam.yaw;
  view.attract = state === 'menu';
  view.focus = state === 'menu' ? attractFocus(menuT) : undefined;
  safely('render', () => (r3d ? r3d.render(game, view, ctx, mctx) : render(ctx, mctx, game, view)));
}

function frame(now: number) {
  if (manualClock) return;
  // Schedule first: whatever goes wrong below, the game keeps running.
  requestAnimationFrame(frame);
  const real = Math.min(0.05, (now - last) / 1000);
  last = now;
  // Mobile browsers can fire `resize` before the rotated size settles; catch any size the event missed.
  if (innerWidth !== view.w || innerHeight !== view.h) view = measureView(canvas);
  safely('step', () => step(real));
  if (now - lastHud > 100) {
    lastHud = now;
    if (state === 'play') safely('hud', () => hud.update(game, input));
    safely('radio', () => radio.tick(now));
  }
}

let sawPointer = false;
function markTouch(on: boolean) {
  if (input.touchMode !== on) input.touchMode = on;
  document.body.classList.toggle('touch', on);
}

function boot() {
  // SDK resolves in the background; the game never blocks on it (it can be slow or blocked).
  platform.loadingStart();
  void platform.init();
  platform.onReady(() => {
    // Device type from the SDK, unless real input has already told us.
    const dev = platform.device;
    if (dev && !sawPointer) markTouch(dev !== 'desktop');
    if (syncProgress()) {
      difficulty = loadDifficulty();
      if (state === 'menu') { stage = loadStage(); game = freshGame(); }
      refreshStagePicker();
    }
  });
  showStageBrief(stage);
  refreshStagePicker();
  game = freshGame(); // attract mode: a live city behind the menu
  markTouch(matchMedia('(pointer:coarse)').matches); // fallback until the SDK reports the device
  addEventListener('pointerdown', (e) => { sawPointer = true; markTouch(e.pointerType === 'touch'); }, { capture: true });

  mountDifficultyPicker(difficulty, (id) => {
    difficulty = id; saveDifficulty(id);
    refreshStagePicker();
    if (state === 'menu') game = freshGame();
  });
  attachKeyboard(
    input,
    () => (state === 'play' ? pause() : resume()),
    () => {
      if (state !== 'play') return;
      input.aimMode = input.aimMode === 'auto' ? 'manual' : 'auto';
      saveAimMode(input.aimMode);
      radio.push('Aim', input.aimMode === 'auto' ? 'Auto-aim on. Point at an enemy to pick it.' : 'Manual aim. Aim with the mouse.');
    },
  );
  // Arrow keys browse the stage carousel on the title screen.
  addEventListener('keydown', (e) => {
    if (state !== 'menu' || $('menu').hidden) return;
    if (e.code === 'ArrowLeft') stepStage(-1);
    else if (e.code === 'ArrowRight') stepStage(1);
  });
  attachPointer(input, canvas);
  attachLook(input, canvas, () => state === 'play' && wantLock(), () => pause());
  applyView();
  for (const id of ['viewBtn', 'pViewBtn']) $(id).onclick = toggleView;
  attachTouch(input, canvas, $('knob'), $('dashBtn'), $('weapon'));
  addEventListener('blur', () => pause(true));
  addEventListener('resize', () => { view = measureView(canvas); });

  // Every button clicks.
  document.addEventListener('click', (e) => {
    if (e.target instanceof Element && e.target.closest('button:not(#dashBtn)')) play('click');
  });

  startBtn.onclick = start;
  againBtn.onclick = retry;
  nextBtn.onclick = goNext;
  $('endMenuBtn').onclick = toMenu;
  $('resumeBtn').onclick = resume;
  $('restartBtn').onclick = () => { platform.gameplayStop(); start(); };
  $('pauseMenuBtn').onclick = toMenu;
  $('pauseBtn').onclick = () => pause();
  $('howBtn').onclick = () => showScreen('how');
  $('kitBtn').onclick = () => openKit('menu');
  $('endKitBtn').onclick = () => openKit('end');
  $('kitBack').onclick = closeKit;
  $('howBack').onclick = () => showScreen('menu');
  for (const id of ['sfxBtn', 'pSfxBtn']) $(id).onclick = () => setAudio({ sfx: !audio.sfx });
  for (const id of ['musicBtn', 'pMusicBtn']) $(id).onclick = () => setAudio({ music: !audio.music });
  setAudio(audio);

  // Any first key, click or touch starts a first-time visitor's run (capture phase: before it's used for play).
  for (const ev of ['keydown', 'pointerdown'] as const) addEventListener(ev, () => { if (state === 'ready') begin(); }, { capture: true });

  const firstVisit = Object.keys(loadRecords()).length === 0 && loadCleared().size === 0;
  if (firstVisit) firstRun();
  else {
    showScreen('menu');
    music.play('menu');
  }
  requestAnimationFrame(frame);
  requestAnimationFrame(() => requestAnimationFrame(() => platform.loadingStop())); // after the first screen has painted
}

boot();

// Dev-only hooks for automated playtests and store-video capture; stripped from production builds.
if (import.meta.env.DEV) {
  Object.assign(window, { __debug: { get game() { return game; }, get state() { return state; }, get r3d() { return r3d; }, input, engine, play } });
  if (new URLSearchParams(location.search).has('autopilot')) {
    import('./dev/autopilot').then(({ makeAutopilot }) => {
      const pilot = makeAutopilot();
      let clock = 0;
      Object.assign(window, {
        __autopilot: {
          /** Start a run already `warp` seconds in, so the horde is up to speed. `zoom` frames the action tighter. */
          start(warp = 0, zoom = 1) {
            manualClock = true;
            view = { ...view, z: view.z * zoom };
            game = freshGame();
            state = 'play';
            showScreen(null);
            showStageCard(stage, game.goal);
            hud.reset(game, input.touchMode, input.behind);
            platform.gameplayStart();
            game.t = warp;
          },
          step(dt: number) {
            clock += dt * 1000;
            pilot(game, input, dt);
            step(dt);
            hud.update(game, input);
            radio.tick(performance.now());
            return clock;
          },
        },
      });
    });
  }
}
