import { MAX_POWER, PLAYER } from '../config';
import { $ } from '../core/dom';
import { formatTime } from '../core/math';
import { nextHint } from '../game/guide';
import { totalPieces } from '../game/missions';
import type { Game } from '../game/types';
import type { Input } from '../input/input';

export class Hud {
  private hp = $('hpF');
  private inf = $('infF');
  private ammo = $('ammo');
  private pieces = $('pieces');
  private piecesLabel = $('piecesLabel');
  private mapName = $('mapName');
  private kills = $('kills');
  private clock = $('clock');
  private obj = $('objT');
  private hint = $('hintT');
  private aim = $('aim');
  private power = $('power');

  update(g: Game, input: Input) {
    const p = g.p;
    const h = nextHint(g, input.touchMode);
    if (this.hint.textContent !== h.text) this.hint.textContent = h.text;
    this.hint.classList.toggle('urgent', h.urgent);
    this.aim.textContent = input.touchMode || input.aimMode === 'auto' ? 'AUTO' : 'MANUAL';
    this.hp.style.width = `${Math.max(0, (p.hp / PLAYER.hp) * 100)}%`;
    this.inf.style.width = `${Math.min(100, p.inf)}%`;
    this.ammo.textContent = p.ammo > 0 ? String(p.ammo) : 'BAT';
    this.pieces.textContent = `${g.pieces} / ${totalPieces(g)}`;
    if (this.piecesLabel.textContent !== g.stage.piece.hud) this.piecesLabel.textContent = g.stage.piece.hud;
    if (this.mapName.textContent !== g.stage.theme.mapName) this.mapName.textContent = g.stage.theme.mapName;
    this.kills.textContent = String(g.kills);
    this.power.textContent = p.power >= MAX_POWER ? 'MAX' : `Lv ${p.power}/${MAX_POWER}`;
    this.clock.textContent = formatTime(g.t, true);
  }

  objective(text: string) {
    this.obj.textContent = text;
  }
}
