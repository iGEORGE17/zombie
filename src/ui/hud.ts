import { FIREPOWER, MAX_POWER, WEAPONS } from '../config';
import { $ } from '../core/dom';
import { formatTime } from '../core/math';
import { killsToNextLevel } from '../game/firepower';
import { nextHint } from '../game/guide';
import { totalPieces } from '../game/missions';
import { streakMult } from '../game/score';
import type { Game } from '../game/types';
import type { Input } from '../input/input';

const svgUse = (id: string, cls = '') =>
  `<svg class="${cls}" viewBox="0 0 24 24"><use href="#${id}"/></svg>`;

/** Writes only when the value changed, so the 10 Hz HUD tick doesn't thrash layout. */
function setText(el: HTMLElement, v: string) { if (el.textContent !== v) el.textContent = v; }

export class Hud {
  private hp = $('hpF');
  private hpN = $('hpN');
  private hpV = $('hpV');
  private inf = $('infF');
  private infN = $('infN');
  private infV = $('infV');
  private ammo = $('ammo');
  private wname = $('wname');
  private wsub = $('wsub');
  private dashPip = $('dashPip');
  private dashCdT = $('dashCdT');
  private pips = $('pips');
  private pieces = $('pieces');
  private mapName = $('mapName');
  private clock = $('clock');
  private obj = $('objT');
  private hint = $('hintT');
  private aim = $('aim');
  private score = $('score');
  private streak = $('streak');
  private bossBar = $('bossBar');
  private bossName = $('bossName');
  private bossF = $('bossF');
  private tut = $('tut');

  private shownScore = -1;
  private shownPieces = -1;
  private shownPower = -1;
  private pieceStyle = '';

  /** New run: reset the counters that animate on change and show the controls overlay. */
  reset(g: Game, touch: boolean, behind = false) {
    this.shownScore = this.shownPieces = this.shownPower = -1;
    this.pieceStyle = '';
    this.tut.innerHTML = touch
      ? '<div><kbd>Left stick</kbd>Move</div><div><kbd>Auto-fire</kbd>Shoots the nearest enemy</div><div><kbd>DASH</kbd>Dodge</div>'
      : behind
        ? '<div><kbd>Mouse</kbd>Look</div><div><kbd>WASD</kbd>Move</div><div><kbd>Click</kbd>/<kbd>Space</kbd>Shoot</div><div><kbd>Shift</kbd>Dash</div><div><kbd>P</kbd>Pause</div>'
        : '<div><kbd>WASD</kbd>Move</div><div><kbd>Space</kbd>/<kbd>Click</kbd>Shoot (auto-aims)</div><div><kbd>Shift</kbd>Dash</div><div><kbd>P</kbd>Pause</div>';
    this.tut.hidden = true;
    void this.tut.offsetWidth;
    this.tut.hidden = false;
    this.update(g, { touchMode: touch, aimMode: 'auto', behind });
  }

  update(g: Game, input: Pick<Input, 'touchMode' | 'aimMode' | 'behind'>) {
    const p = g.p;
    const h = nextHint(g, input.touchMode, input.behind);
    setText(this.hint, h.text);
    this.hint.classList.toggle('urgent', h.urgent);
    setText(this.aim, input.touchMode || input.aimMode === 'auto' ? 'ON' : 'OFF');

    const hp = Math.max(0, p.hp);
    this.hp.style.width = `${(hp / p.stats.maxHp) * 100}%`;
    setText(this.hpN, String(Math.ceil(hp)));
    this.hpV.classList.toggle('low', hp < 35);
    this.inf.style.width = `${Math.min(100, p.inf)}%`;
    setText(this.infN, `${Math.floor(Math.min(100, Math.max(0, p.inf)))}%`);
    this.infV.classList.toggle('high', p.inf >= 70);

    const special = p.special && p.useSpecial ? p.special : null;
    if (special) {
      setText(this.ammo, String(special.ammo));
      setText(this.wname, WEAPONS[special.id].name);
    } else {
      setText(this.ammo, p.ammo > 0 ? String(p.ammo) : 'BAT');
      setText(this.wname, FIREPOWER.levels[p.power].name);
    }
    this.wname.classList.toggle('special', !!special);
    this.ammo.classList.toggle('empty', !special && p.ammo === 0);
    // The other weapon you're carrying, so you know what Q / a tap swaps to.
    const other = special ? `Pistol ${p.ammo}` : p.special ? `${WEAPONS[p.special.id].name} ${p.special.ammo}` : '';
    this.wsub.hidden = !other;
    if (other) setText(this.wsub, `${input.touchMode ? 'Tap' : 'Q'}: ${other}`);
    if (p.power !== this.shownPower) {
      this.shownPower = p.power;
      this.pips.innerHTML = Array.from({ length: MAX_POWER }, (_, i) => `<i class="${i < p.power ? 'on' : ''}"></i>`).join('');
    }
    this.dashPip.classList.toggle('cool', p.dashCd > 0);
    this.dashCdT.style.transform = `scaleY(${Math.min(1, p.dashCd / p.stats.dashCd)})`;
    this.pips.title = p.power >= MAX_POWER ? 'Max firepower' : `${killsToNextLevel(g)} Ash Crew kills to the next power-up`;

    if (g.score !== this.shownScore) {
      if (this.shownScore >= 0 && g.score > this.shownScore) {
        this.score.classList.remove('bump'); void this.score.offsetWidth; this.score.classList.add('bump');
      }
      this.shownScore = g.score;
      setText(this.score, g.score.toLocaleString('en-US'));
    }
    const mult = streakMult(g.streak);
    this.streak.hidden = g.streak < 2;
    if (g.streak >= 2) setText(this.streak, `${g.streak} streak ×${mult.toFixed(1)}`);

    const style = `i-${g.stage.piece.style}`;
    if (style !== this.pieceStyle || g.pieces !== this.shownPieces) {
      const fresh = this.shownPieces >= 0 && g.pieces > this.shownPieces;
      this.pieces.innerHTML = Array.from({ length: totalPieces(g) }, (_, i) =>
        svgUse(style, i < g.pieces ? `got${fresh && i === g.pieces - 1 ? ' pop' : ''}` : '')).join('');
      this.pieces.title = `${g.stage.piece.hud}: ${g.pieces} / ${totalPieces(g)}`;
      this.pieceStyle = style; this.shownPieces = g.pieces;
    }

    const b = g.boss, showBoss = b.alert && !b.dead;
    this.bossBar.hidden = !showBoss;
    if (showBoss) {
      setText(this.bossName, g.stage.boss.name.replace(/^the /, ''));
      this.bossF.style.width = `${Math.max(0, (b.hp / b.max) * 100)}%`;
    }

    setText(this.mapName, g.stage.theme.mapName);
    setText(this.clock, formatTime(g.t, true));
  }

  objective(text: string) {
    setText(this.obj, text);
  }
}
