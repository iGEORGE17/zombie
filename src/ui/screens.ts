import { DIFFICULTY, type DifficultyId } from '../config';
import { reducedMotion } from '../core/env';
import { $ } from '../core/dom';
import { formatTime } from '../core/math';
import { startConfetti, stopConfetti } from './confetti';
import { CLEAN_INFECTION, type RunResult } from '../game/score';
import { KIT_MAX, type KitSave, type UpgradeId, UPGRADES, costOf, dailyReady } from '../game/kit';
import type { EndReason, Game } from '../game/types';
import type { StageRecord } from '../save/prefs';
import { STAGES, type StageDef, type StageId, nextStage } from '../stages';

const menu = $('menu'), how = $('how'), end = $('end'), pause = $('pause'), kit = $('kit'), card = $('stageCard');
const star = (cls = '') => `<svg class="${cls}" viewBox="0 0 24 24"><use href="#i-star"/></svg>`;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/**
 * How long the stage title card stays up (matches .stage-card in styles.css). While it's up it is the only
 * text on screen: the objective panel waits (body.intro) and the radio holds the intro until it's gone.
 */
export const STAGE_CARD_MS = 2400;

/** Title card shown for a moment when a run starts. */
export function showStageCard(stage: StageDef, goal: string) {
  document.body.classList.add('intro');
  $('stageNum').textContent = `Stage ${stage.number}`;
  $('stageName').textContent = stage.name;
  $('stageGoal').textContent = goal;
  card.hidden = true;
  void card.offsetWidth; // restart the CSS animation
  card.hidden = false;
}
card.addEventListener('animationend', () => { card.hidden = true; document.body.classList.remove('intro'); });

/** How-to-play briefing for the selected stage. `**text**` in the brief is highlighted. */
export function showStageBrief(stage: StageDef) {
  $('howEye').textContent = `Stage ${stage.number} · ${stage.name}`;
  $('brief').replaceChildren(
    ...stage.brief.map((para) => {
      const p = document.createElement('p');
      p.className = 'brief';
      para.split('**').forEach((chunk, i) => {
        if (!chunk) return;
        if (i % 2) { const s = document.createElement('strong'); s.textContent = chunk; p.append(s); }
        else p.append(chunk);
      });
      return p;
    }),
  );
}

const DEATHS: Record<Exclude<EndReason, 'win'>, { eye: string; title: string; text: string }> = {
  inf: {
    eye: 'Signal lost', title: 'You turned',
    text: 'The infection reached your bloodstream before the cure did. Green suppressant vials push it back.',
  },
  hp: {
    eye: 'Signal lost', title: 'Fallen',
    text: 'The streets took you. Keep moving, shoot from range and grab field dressings.',
  },
};

/** `ready`: the first-visit "Move to start" prompt over a live, frozen run (not a full screen). */
export type ScreenId = 'menu' | 'how' | 'end' | 'pause' | 'kit' | 'ready' | null;
export function showScreen(id: ScreenId) {
  if (id !== 'end') stopConfetti();
  $('ready').hidden = id !== 'ready';
  document.body.classList.toggle('waiting', id === 'ready');
  menu.hidden = id !== 'menu';
  how.hidden = id !== 'how';
  end.hidden = id !== 'end';
  pause.hidden = id !== 'pause';
  kit.hidden = id !== 'kit';
  const first = id && id !== 'ready' && { menu: 'startBtn', how: 'howBack', end: 'againBtn', pause: 'resumeBtn', kit: 'kitBack' }[id];
  if (first && !(id === 'end' && !$('nextBtn').hidden)) $(first).focus({ preventScroll: true });
}

let countRaf = 0;
/** Count a number up into `el` over `ms`. */
function countUp(el: HTMLElement, to: number, ms: number) {
  cancelAnimationFrame(countRaf);
  if (reducedMotion || to <= 0) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const tick = (now: number) => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(to * e);
    if (k < 1) countRaf = requestAnimationFrame(tick);
  };
  countRaf = requestAnimationFrame(tick);
}

/** End screen with stars, score breakdown and best. On a win with another stage after it, offers "Next stage". */
/** Scrap paid out for a run: what it earned (after any daily bonus), and the bank afterwards. */
export interface ScrapPay { gained: number; daily: boolean; bank: number; canBuy: boolean }

/** Bank line and Upgrades-button glow on the end card (also refreshed after buying from it). */
export function showEndBank(bank: number, canBuy: boolean) {
  $('scrapBank').textContent = `${fmt(bank)} in the bank`;
  $('endKitBtn').className = canBuy ? 'btn ghost glow' : 'btn ghost';
}

export function showEnd(g: Game, reason: EndReason, r: RunResult, prev: StageRecord | null, pay: ScrapPay) {
  const e = reason === 'win' ? g.stage.win : DEATHS[reason];
  $('endEye').textContent = e.eye;
  $('endEye').style.color = reason === 'win' ? 'var(--serum)' : '';
  $('endH').textContent = e.title;
  $('endP').textContent = e.text;

  const labels = ['Clear the stage', `Under ${formatTime(r.par)}`, `Infection under ${CLEAN_INFECTION}%`];
  $('stars').innerHTML = labels.map((l, i) =>
    `<div class="st${r.starsEarned[i] ? ' on' : ''}" style="--d:${i}">${star()}<span>${l}</span></div>`).join('');
  $('stars').querySelectorAll<HTMLElement>('.st.on svg').forEach((s, i) => { s.style.animationDelay = `${0.25 + i * 0.25}s`; });

  countUp($('total'), r.total, 900);
  $('newBest').hidden = !(prev ? r.total > prev.score : r.win);

  const rows: [string, number][] = [[`Kills (${r.kills})`, r.killScore]];
  if (r.win) rows.push(['Clear bonus', r.clearBonus], ['Time bonus', r.timeBonus], ['Health bonus', r.healthBonus]);
  if (prev) rows.push([`Best on ${g.diff.label}`, Math.max(prev.score, r.total)]);
  $('breakdown').innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${fmt(v)}</dd>`).join('');

  $('scrapGain').textContent = `+${fmt(pay.gained)}`;
  $('scrapDaily').hidden = !pay.daily;
  // Something affordable: the Upgrades button lights up.
  showEndBank(pay.bank, pay.canBuy);

  $('sT').textContent = formatTime(g.t);
  $('sK').textContent = String(g.kills);
  $('sStreak').textContent = String(r.bestStreak);
  $('sM').textContent = g.diff.label;

  const next = reason === 'win' ? nextStage(g.stage) : null;
  // Beating the last stage finishes the campaign: banner and confetti
  const finale = reason === 'win' && !next;
  $('finale').hidden = !finale;
  if (finale) $('finaleP').textContent = `You cleared all ${STAGES.length} stages on ${g.diff.label} and got the cure out. Lazarus City will live.`;
  const nextBtn = $<HTMLButtonElement>('nextBtn');
  nextBtn.hidden = !next;
  if (next) nextBtn.textContent = `Next: ${next.name}`;
  $('againBtn').textContent = reason === 'win' ? 'Play again' : 'Retry';
  $('againBtn').className = next ? 'btn ghost' : 'btn';
  showScreen('end');
  if (finale) startConfetti($<HTMLCanvasElement>('confetti'));
  (next ? nextBtn : $('againBtn')).focus({ preventScroll: true });
}

/** Difficulty: two-way segmented toggle. */
export function mountDifficultyPicker(selected: DifficultyId, onChange: (id: DifficultyId) => void) {
  const box = $('mode');
  box.replaceChildren(...Object.values(DIFFICULTY).map((d) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(d.id === selected));
    b.innerHTML = `<b>${d.label}</b><small>${d.blurb}</small>`;
    b.onclick = () => {
      box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      onChange(d.id);
    };
    return b;
  }));
}

export interface StagePickerOpts {
  selected: StageId;
  unlocked: (s: StageDef) => boolean;
  record: (s: StageDef) => StageRecord | null;
  thumb: (s: StageDef) => HTMLCanvasElement | null;
  /** An unlocked stage was brought into view (it becomes the one Play starts). */
  onSelect: (id: StageId) => void;
  /** Whether the stage in view can be played (locked stages can be browsed, not started). */
  onPlayable: (playable: boolean, s: StageDef) => void;
}

let picker: StagePickerOpts | null = null;
let viewIndex = 0;

/**
 * Stage carousel: one big card (minimap thumbnail, name, stars, best on the current difficulty),
 * arrows to browse, and a dot per stage. Locked stages can be viewed and say how to unlock them.
 * Call again whenever records or locks change.
 */
export function mountStagePicker(o: StagePickerOpts) {
  picker = o;
  viewIndex = Math.max(0, STAGES.findIndex((s) => s.id === o.selected));
  renderPicker();
}

/** Browse the carousel by `dir` (−1 / +1), e.g. from the arrow keys. */
export function stepStage(dir: number) {
  if (!picker) return;
  viewIndex = (viewIndex + dir + STAGES.length) % STAGES.length;
  const s = STAGES[viewIndex];
  if (picker.unlocked(s)) picker.onSelect(s.id);
  renderPicker();
}

function renderPicker() {
  const o = picker;
  if (!o) return;
  const box = $('stagePick'), s = STAGES[viewIndex], i = viewIndex, open = o.unlocked(s), rec = o.record(s);

  const card = document.createElement('div');
  card.className = `stage${open ? '' : ' locked'}`;
  const c = document.createElement('canvas');
  c.width = 96; c.height = 74;
  const src = o.thumb(s), cx = c.getContext('2d');
  if (src && cx) {
    cx.imageSmoothingEnabled = false; cx.drawImage(src, 0, 0, c.width, c.height);
    if (!open) { cx.fillStyle = 'rgba(0,0,0,.6)'; cx.fillRect(0, 0, c.width, c.height); }
  }
  const info = document.createElement('div');
  const stars = Array.from({ length: 3 }, (_, k) => star(rec && k < rec.stars ? 'on' : '')).join('');
  info.innerHTML = `<div class="nm"><small>Stage ${s.number} of ${STAGES.length}</small>${s.name}</div>` + (open
    ? `<div class="meta"><span class="mini-stars">${stars}</span>${rec ? `<span>Best ${fmt(rec.score)}</span>` : '<span>New</span>'}</div><div class="blurb">${s.blurb}</div>`
    : `<div class="meta lockmsg"><svg viewBox="0 0 24 24"><use href="#i-lock"/></svg>Clear ${STAGES[i - 1].name} to unlock</div>`);
  card.append(c, info);

  const arrow = (dir: number, label: string, glyph: string) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'arrow'; b.setAttribute('aria-label', label); b.textContent = glyph;
    b.onclick = () => stepStage(dir);
    return b;
  };
  const row = document.createElement('div');
  row.className = 'carousel';
  row.append(arrow(-1, 'Previous stage', '‹'), card, arrow(1, 'Next stage', '›'));

  const dots = document.createElement('div');
  dots.className = 'dots';
  STAGES.forEach((d, k) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dot${k === i ? ' cur' : ''}${o.unlocked(d) ? '' : ' off'}${(o.record(d)?.stars ?? 0) > 0 ? ' done' : ''}`;
    b.setAttribute('aria-label', `Stage ${d.number}: ${d.name}${o.unlocked(d) ? '' : ' (locked)'}`);
    b.onclick = () => stepStage(k - viewIndex);
    dots.append(b);
  });
  box.replaceChildren(row, dots);
  o.onPlayable(open, s);
}

/** "★ 7 / 30" across every stage and difficulty. */
export function showStarTotal(got: number, max: number) {
  $('starTotal').innerHTML = `${star('on')}<span>${got} / ${max}</span>`;
}

/** Reflect an audio toggle on every button that controls it. */
export function setToggle(ids: string[], on: boolean) {
  for (const id of ids) $(id).setAttribute('aria-pressed', String(on));
}

/** Quick black dip used between the menu and a run. */
export function fadeThrough(then: () => void) {
  const f = $('fade');
  if (reducedMotion) { then(); return; }
  f.classList.add('on');
  setTimeout(() => { then(); f.classList.remove('on'); }, 220);
}

/** Field-kit screen: one row per upgrade with its level, what the next level does, and a Buy button. */
export function renderKit(save: KitSave, onBuy: (id: UpgradeId) => void) {
  $('kitScrap').textContent = fmt(save.scrap);
  $('kitDaily').textContent = dailyReady(save) ? "Today's first run pays double" : '';
  $('kitList').replaceChildren(...UPGRADES.map((u) => {
    const lv = save.levels[u.id], cost = costOf(save.levels, u.id);
    const row = document.createElement('div');
    row.className = 'kit-row';
    const h = document.createElement('h3');
    h.textContent = u.name;
    const p = document.createElement('p');
    p.textContent = lv >= KIT_MAX ? u.effect(lv) : lv ? `${u.effect(lv)} \u2192 next: ${u.effect(lv + 1)}` : `Next: ${u.effect(lv + 1)}`;
    const pips = document.createElement('div');
    pips.className = 'pips';
    pips.innerHTML = Array.from({ length: KIT_MAX }, (_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('');
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn';
    b.textContent = cost === null ? 'Max' : `${fmt(cost)}`;
    b.disabled = cost === null || save.scrap < cost;
    b.setAttribute('aria-label', cost === null ? `${u.name}: maxed` : `Buy ${u.name} level ${lv + 1} for ${cost} scrap`);
    b.onclick = () => onBuy(u.id);
    row.append(h, p, pips, b);
    return row;
  }));
}
