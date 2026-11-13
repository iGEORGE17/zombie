import { DIFFICULTY, type DifficultyId } from '../config';
import { reducedMotion } from '../core/env';
import { $ } from '../core/dom';
import { formatTime } from '../core/math';
import { CLEAN_INFECTION, type RunResult } from '../game/score';
import type { EndReason, Game } from '../game/types';
import type { StageRecord } from '../save/prefs';
import { STAGES, type StageDef, type StageId, nextStage } from '../stages';

const menu = $('menu'), how = $('how'), end = $('end'), pause = $('pause'), card = $('stageCard');
const star = (cls = '') => `<svg class="${cls}" viewBox="0 0 24 24"><use href="#i-star"/></svg>`;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');

/** Title card shown for a moment when a run starts. */
export function showStageCard(stage: StageDef, goal: string) {
  $('stageNum').textContent = `Stage ${stage.number}`;
  $('stageName').textContent = stage.name;
  $('stageGoal').textContent = goal;
  card.hidden = true;
  void card.offsetWidth; // restart the CSS animation
  card.hidden = false;
}
card.addEventListener('animationend', () => { card.hidden = true; });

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

export type ScreenId = 'menu' | 'how' | 'end' | 'pause' | null;
export function showScreen(id: ScreenId) {
  menu.hidden = id !== 'menu';
  how.hidden = id !== 'how';
  end.hidden = id !== 'end';
  pause.hidden = id !== 'pause';
  const first = id && { menu: 'startBtn', how: 'howBack', end: 'againBtn', pause: 'resumeBtn' }[id];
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
export function showEnd(g: Game, reason: EndReason, r: RunResult, prev: StageRecord | null) {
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

  $('sT').textContent = formatTime(g.t);
  $('sK').textContent = String(g.kills);
  $('sStreak').textContent = String(r.bestStreak);
  $('sM').textContent = g.diff.label;

  const next = reason === 'win' ? nextStage(g.stage) : null;
  const nextBtn = $<HTMLButtonElement>('nextBtn');
  nextBtn.hidden = !next;
  if (next) nextBtn.textContent = `Next: ${next.name}`;
  $('againBtn').textContent = reason === 'win' ? 'Play again' : 'Retry';
  $('againBtn').className = next ? 'btn ghost' : 'btn';
  showScreen('end');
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

/**
 * Stage cards: minimap thumbnail, name, stars and best score on the current difficulty.
 * Locked stages show a padlock and why. Call again whenever records or locks change.
 */
export function mountStagePicker(
  selected: StageId, unlocked: (s: StageDef) => boolean, record: (s: StageDef) => StageRecord | null,
  thumb: (s: StageDef) => HTMLCanvasElement | null, onChange: (id: StageId) => void,
) {
  const box = $('stagePick');
  box.replaceChildren(...STAGES.map((s, i) => {
    const open = unlocked(s), rec = record(s);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'stage';
    b.disabled = !open;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(s.id === selected && open));
    const c = document.createElement('canvas');
    c.width = 54; c.height = 42;
    const src = thumb(s), cx = c.getContext('2d');
    if (src && cx) {
      cx.imageSmoothingEnabled = false; cx.drawImage(src, 0, 0, c.width, c.height);
      if (!open) { cx.fillStyle = 'rgba(0,0,0,.55)'; cx.fillRect(0, 0, c.width, c.height); }
    }
    const info = document.createElement('div');
    const stars = Array.from({ length: 3 }, (_, k) => star(rec && k < rec.stars ? 'on' : '')).join('');
    info.innerHTML = `<div class="nm"><small>Stage ${s.number}</small>${s.name}</div>` + (open
      ? `<div class="meta"><span class="mini-stars">${stars}</span>${rec ? `<span>Best ${fmt(rec.score)}</span>` : '<span>New</span>'}</div>`
      : `<div class="meta">Clear ${STAGES[i - 1].name}</div>`);
    b.append(c, info);
    if (!open) b.insertAdjacentHTML('beforeend', '<svg class="lockico" viewBox="0 0 24 24"><use href="#i-lock"/></svg>');
    b.title = open ? s.blurb : `Clear ${STAGES[i - 1].name} to unlock.`;
    b.onclick = () => {
      if (!open) return;
      box.querySelectorAll('.stage').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
      onChange(s.id);
    };
    return b;
  }));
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
