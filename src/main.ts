import '@fontsource/saira-stencil-one/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import './styles.css';
import { DIFFICULTY } from './config';
import { $ } from './core/dom';
import { newGame } from './game/state';
import type { Game, Hooks } from './game/types';
import { update } from './game/update';
import { Input } from './input/input';
import { attachKeyboard } from './input/keyboard';
import { attachPointer } from './input/pointer';
import { attachTouch } from './input/touch';
import { platform } from './platform/crazygames';
import { measureView, render } from './render/renderer';
import {
  isUnlocked, loadAimMode, loadCleared, loadDifficulty, loadStage, markCleared, saveAimMode, saveDifficulty, saveStage,
} from './save/prefs';
import { type StageDef, nextStage, stageById } from './stages';
import { Hud } from './ui/hud';
import { Radio } from './ui/radio';
import {
  hideScreens, mountDifficultyPicker, mountStagePicker, setPaused, showEnd, showStageBrief, showStageCard,
} from './ui/screens';
import { type Level, makeLevel } from './world/level';

type State = 'menu' | 'play' | 'pause' | 'end';

const canvas = $<HTMLCanvasElement>('cv');
const ctx = canvas.getContext('2d')!;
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

/** Each stage's city is generated and painted once, on first use. */
const levels = new Map<StageDef, Level>();
const levelFor = (s: StageDef) => {
  let l = levels.get(s);
  if (!l) { l = makeLevel(s); levels.set(s, l); }
  return l;
};

const hooks: Hooks = {
  radio: (who, text, cls) => radio.push(who, text, cls),
  objective: (text) => hud.objective(text),
  end: (reason) => {
    state = 'end';
    input.reset();
    platform.gameplayStop();
    if (reason === 'win') {
      platform.happytime();
      markCleared(game.stage.id);
      refreshStagePicker();
    }
    showEnd(game, reason);
  },
};

function freshGame(): Game {
  radio.clear();
  return newGame(levelFor(stage), hooks, { diff: DIFFICULTY[difficulty] });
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
  mountStagePicker(stage.id, (s) => isUnlocked(s, cleared), (id) => selectStage(stageById(id)));
}

function start() {
  game = freshGame();
  state = 'play';
  hideScreens();
  showStageCard(stage);
  canvas.focus?.();
  last = performance.now();
  platform.gameplayStart();
}

/** `byBlur`: the platform already tracks focus, so focus-loss pauses are not reported to the SDK. */
function pause(byBlur = false) {
  if (state !== 'play') return;
  state = 'pause';
  setPaused(true);
  input.reset();
  if (!byBlur) platform.gameplayStop();
}

function resume() {
  if (state !== 'pause') return;
  state = 'play';
  setPaused(false);
  last = performance.now();
  platform.gameplayStart();
}

/** Between runs is a natural break: show a midgame ad (continues immediately when there is none). */
async function afterBreak(then: () => void) {
  againBtn.disabled = nextBtn.disabled = true;
  await platform.midgameAd();
  againBtn.disabled = nextBtn.disabled = false;
  then();
}

const retry = () => afterBreak(start);
function goNext() {
  const next = nextStage(stage);
  if (!next) return;
  afterBreak(() => { selectStage(next); start(); });
}

let last = performance.now();
let lastHud = 0;
/** Dev autopilot recording steps frames by hand instead of on rAF. */
let manualClock = false;
function frame(now: number) {
  if (manualClock) return;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state === 'play') update(game, input, dt);
  render(ctx, mctx, game, view);
  if (now - lastHud > 100) {
    hud.update(game, input);
    radio.tick(now);
    lastHud = now;
  }
  requestAnimationFrame(frame);
}

function boot() {
  // SDK resolves in the background; the game never blocks on it (it can be slow or blocked).
  void platform.init();
  showStageBrief(stage);
  refreshStagePicker();
  game = freshGame(); // attract mode: a live, paused city behind the menu

  mountDifficultyPicker(difficulty, (id) => { difficulty = id; saveDifficulty(id); });
  attachKeyboard(
    input,
    () => (state === 'play' ? pause() : resume()),
    () => {
      input.aimMode = input.aimMode === 'auto' ? 'manual' : 'auto';
      saveAimMode(input.aimMode);
      radio.push('Aim', input.aimMode === 'auto' ? 'Auto-aim on. Point at an enemy to pick it.' : 'Manual aim. Aim with the mouse.');
    },
  );
  attachPointer(input, canvas);
  attachTouch(input, canvas, $('knob'), $('fire'));
  addEventListener('blur', () => pause(true));
  addEventListener('resize', () => { view = measureView(canvas); });
  startBtn.onclick = start;
  againBtn.onclick = retry;
  nextBtn.onclick = goNext;
  $('resumeBtn').onclick = resume;
  startBtn.disabled = false;
  requestAnimationFrame(frame);
}

boot();

// Dev-only hooks for automated playtests and store-video capture; stripped from production builds.
if (import.meta.env.DEV) {
  Object.assign(window, { __debug: { get game() { return game; }, get state() { return state; } } });
  if (new URLSearchParams(location.search).has('autopilot')) {
    import('./dev/autopilot').then(({ makeAutopilot }) => {
      const pilot = makeAutopilot();
      let clock = 0;
      Object.assign(window, {
        __autopilot: {
          /** Start a run already `warp` seconds in, so the horde is up to speed. */
          start(warp = 0) {
            manualClock = true;
            start();
            game.t = warp;
          },
          step(dt: number) {
            clock += dt * 1000;
            pilot(game, input, dt);
            if (state === 'play') update(game, input, dt);
            render(ctx, mctx, game, view);
            hud.update(game, input);
            radio.tick(performance.now());
            return clock;
          },
        },
      });
    });
  }
}
