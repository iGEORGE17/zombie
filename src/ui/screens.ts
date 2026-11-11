import { DIFFICULTY, type DifficultyId } from '../config';
import { $ } from '../core/dom';
import { formatTime } from '../core/math';
import { totalPieces } from '../game/missions';
import type { EndReason, Game } from '../game/types';
import { STAGES, type StageDef, type StageId, nextStage } from '../stages';

const menu = $('menu'), end = $('end'), pause = $('pause'), card = $('stageCard');

/** Title card shown for a moment when a run starts. */
export function showStageCard(stage: StageDef) {
  $('stageNum').textContent = `Stage ${stage.number}`;
  $('stageName').textContent = stage.name;
  card.hidden = true;
  void card.offsetWidth; // restart the CSS animation
  card.hidden = false;
}
card.addEventListener('animationend', () => { card.hidden = true; });

/** Menu eyebrow and briefing for the selected stage. `**text**` in the brief is highlighted. */
export function showStageBrief(stage: StageDef) {
  $('menuEye').textContent = `Stage ${stage.number} · ${stage.name}`;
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
    text: 'The strain reached your bloodstream before the cure did. Grab suppressant vials to slow it next time.',
  },
  hp: {
    eye: 'Signal lost', title: 'Fallen',
    text: 'The streets took you. Kill from range, keep moving, and hoard field dressings.',
  },
};

export function hideScreens() {
  menu.hidden = end.hidden = pause.hidden = true;
}

export function showMenu() {
  end.hidden = pause.hidden = true;
  menu.hidden = false;
}

export function setPaused(paused: boolean) {
  pause.hidden = !paused;
}

/** End screen. On a win with another stage after it, offers "Next stage". */
export function showEnd(g: Game, reason: EndReason) {
  const e = reason === 'win' ? g.stage.win : DEATHS[reason];
  $('endEye').textContent = e.eye;
  $('endH').textContent = e.title;
  $('endP').textContent = e.text;
  $('sT').textContent = formatTime(g.t);
  $('sK').textContent = String(g.kills);
  $('sPL').textContent = g.stage.piece.hud;
  $('sP').textContent = `${g.pieces}/${totalPieces(g)}`;
  $('sM').textContent = g.diff.label;
  $('sS').textContent = g.stage.name;

  const next = reason === 'win' ? nextStage(g.stage) : null;
  const nextBtn = $<HTMLButtonElement>('nextBtn');
  nextBtn.hidden = !next;
  if (next) nextBtn.textContent = `Next: ${next.name}`;
  $('againBtn').textContent = reason === 'win' ? 'Play again' : 'Run it again';
  end.hidden = false;
  (next ? nextBtn : $('againBtn')).focus();
}

/** Radio-card group (shared look for stage and difficulty pickers). */
function radioCards<T extends string>(
  box: HTMLElement, name: string,
  options: { id: T; label: string; blurb: string; disabled?: boolean }[],
  selected: T, onChange: (id: T) => void,
) {
  box.querySelectorAll('label').forEach((l) => l.remove());
  for (const o of options) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = name;
    input.value = o.id;
    input.checked = o.id === selected;
    input.disabled = !!o.disabled;
    input.addEventListener('change', () => { if (input.checked) onChange(o.id); });
    const b = document.createElement('b');
    b.textContent = o.label;
    const small = document.createElement('small');
    small.textContent = o.blurb;
    label.append(input, b, small);
    box.append(label);
  }
}

export function mountDifficultyPicker(selected: DifficultyId, onChange: (id: DifficultyId) => void) {
  radioCards($('mode'), 'difficulty', Object.values(DIFFICULTY), selected, onChange);
}

/** Stage cards; locked stages show why. Call again after a stage is cleared to refresh locks. */
export function mountStagePicker(selected: StageId, unlocked: (s: StageDef) => boolean, onChange: (id: StageId) => void) {
  radioCards(
    $('stagePick'), 'stage',
    STAGES.map((s, i) => ({
      id: s.id,
      label: `${s.number} · ${s.name}`,
      blurb: unlocked(s) ? s.blurb : `Clear ${STAGES[i - 1].name} to unlock.`,
      disabled: !unlocked(s),
    })),
    selected, onChange,
  );
}
