import { html, nothing } from 'lit-html';
import { spotsOf } from '../../domain/board';
import { dartLabel } from '../../domain/darts';
import { allSpots, density, fieldCounts } from '../../domain/heat';
import type { Dart, Game, GameType, XY } from '../../domain/types';
import { S, playerSpots, type GameRow } from '../../data/store';
import { fmt } from '../../lib/util';
import { U, rerender } from '../core';
import { heatBoard } from '../target';
import { GN } from './training';

const SIZE = 206, HALF = 206;
/** Ein Farbton, von dunkel und durchscheinend (wenige Würfe) bis hell (die meisten) */
const RAMP: [at: number, r: number, g: number, b: number, a: number][] = [[0, 122, 52, 4, 0], [0.12, 150, 66, 8, 150], [0.45, 224, 112, 24, 225], [0.75, 250, 160, 70, 245], [1, 255, 236, 205, 255]];
function color(v: number): number[] {
  const i = Math.max(1, RAMP.findIndex(s => v <= s[0])), a = RAMP[i - 1], b = RAMP[i], t = (v - a[0]) / (b[0] - a[0]);
  return [1, 2, 3, 4].map(k => a[k] + (b[k] - a[k]) * t);
}

let last: { key: string; url: string }[] = [];
/** Wurfdichte als Bild; die letzten bleiben gemerkt, weil die Seite oft neu gezeichnet wird */
function heatImage(spots: XY[]): string {
  const key = spots.join(';'), hit = last.find(x => x.key === key);
  if (hit) return hit.url;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  c.width = c.height = SIZE;
  if (!x) return '';
  const img = x.createImageData(SIZE, SIZE);
  density(spots, SIZE, HALF).forEach((v, i) => { if (v > 0.01) img.data.set(color(v), i * 4); });
  x.putImageData(img, 0, 0);
  const url = c.toDataURL();
  last = [{ key, url }, ...last].slice(0, 6);
  return url;
}

const name = (d: Dart) => (d === 'M' ? 'Daneben' : dartLabel(d));
const darts = (n: number) => `${fmt(n, 0)} ${n === 1 ? 'Dart' : 'Darts'}`;
function heatMap(spots: XY[], who: string) {
  const rows = fieldCounts(spots), n = spots.length, pct = (k: number) => `${fmt((k / n) * 100, k / n < 0.1 ? 1 : 0)} %`;
  const hint = (d: Dart) => { const k = rows.find(r => r.d === d)?.n ?? 0; return `${name(d)}: ${darts(k)}${k ? ` (${pct(k)})` : ''}`; };
  return html`<div class="heatbox"><div>${heatBoard(heatImage(spots), `Heatmap von ${who}: ${darts(n)}, am häufigsten ${rows.slice(0, 3).map(r => name(r.d)).join(', ')}`, hint)}
      <div class="heatkey mut small"><span>wenige</span><i></i><span>viele Darts</span></div></div>
    <table class="t"><thead><tr><th>Häufigste Felder</th><th class="r">Darts</th><th class="r">Anteil</th></tr></thead>
      <tbody>${rows.slice(0, 8).map(r => html`<tr><td><b>${name(r.d)}</b></td><td class="r">${fmt(r.n, 0)}</td><td class="r">${pct(r.n)}</td></tr>`)}</tbody></table></div>`;
}

/** Statistik: Heatmap eines Spielers im gewählten Zeitraum, für die gewählte Spielart oder alle. ok = Spiel gehört in diese Statistik */
export function heatCard(pid: string, ok: (g: GameRow) => boolean, type: GameType) {
  const { rows, err } = playerSpots(pid);
  if (!rows?.length) return err && !rows ? html`<section class="card" style="margin-top:14px"><h3 class="h3">Heatmap</h3><p class="mut small">Konnte nicht geladen werden, dafür ist Internet nötig.</p></section>` : nothing;
  const games = new Map(S.games.filter(g => g.inStats && g.pl[pid] && ok(g)).map(g => [g.id, g.type]));
  const every = !!U.heatAll, mine = rows.filter(r => games.has(r.gameId) && (every || games.get(r.gameId) === type));
  const spots = allSpots(mine), n = new Set(mine.map(r => r.gameId)).size;
  return html`<section class="card" style="margin-top:14px"><h3 class="h3">Heatmap</h3>
    <div class="seg" style="margin:8px 0 12px">${([[false, GN[type]], [true, 'Alle Spielarten']] as const).map(([v, l]) => html`<button class=${every === v ? 'on' : ''} aria-pressed=${every === v} @click=${() => { U.heatAll = v; rerender(); }}>${l}</button>`)}</div>
    ${spots.length ? html`${heatMap(spots, S.players.find(p => p.id === pid)?.name ?? '')}
      <p class="mut small">${darts(spots.length)} aus ${n} ${n === 1 ? 'Spiel' : 'Spielen'} im Zeitraum. Gezählt werden nur Darts, die die Kameras im Board-Modus richtig erkannt haben.</p>`
      : html`<p class="mut small">Im Zeitraum gibt es hier keine Darts, die die Kameras erfasst haben.</p>`}</section>`;
}

/** Heatmap je Spieler für ein einzelnes Spiel: direkt danach aus dem Board-Modus, später aus den gespeicherten Aufnahmen */
export function gameHeat(g: Game, nm: (p: string) => string) {
  const visits = g.visits.map((v, i) => ({ p: v.playerId, spots: v.spots ?? spotsOf(g.reads?.[i]) }));
  const maps = g.pids.map(p => ({ p, spots: allSpots(visits.filter(v => v.p === p)) })).filter(x => x.spots.length);
  return maps.map(({ p, spots }) => html`<section class="card" style="margin-top:14px"><h3 class="h3">Heatmap${g.pids.length > 1 ? ` · ${nm(p)}` : ''}</h3>${heatMap(spots, nm(p))}
    <p class="mut small">${darts(spots.length)}, von den Kameras erkannt.</p></section>`);
}
