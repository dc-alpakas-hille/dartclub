import { html, nothing } from 'lit-html';
import { S, pname as storeName, type LiveGame } from '../../data/store';
import { currentPlayer, x01State } from '../../domain/engine';
import type { Game, X01Cfg } from '../../domain/types';
import { U, rerender } from '../core';
import { GN, liveBoard } from './training';

/** Laufende Spiele aller Geräte: Übersicht und Einzelansicht (nur anzeigen) */
const nm = (g: Game, p: string) => g.names?.[p] ?? storeName(p);
const since = (iso: string) => { const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000)); return s < 60 ? 'gerade eben' : s < 3600 ? `vor ${Math.round(s / 60)} Min.` : `vor ${Math.round(s / 3600)} Std.`; };
const ctx = (l: LiveGame) => {
  const t = l.tournamentId ? S.tournaments.find(x => x.id === l.tournamentId) : null;
  const b = t && l.matchKey ? S.results[t.id]?.[l.matchKey]?.board : null;
  return t ? `${t.name}${b ? ' · Board ' + b : ''}` : 'Training';
};

export const openLive = (id: string) => { U.lv = id; location.hash = 'live'; rerender(); };

/** Kurzer Zwischenstand für Listen und Turnierbaum */
export function liveLine(g: Game) {
  if (g.type === 'x01') {
    const s = x01State(g);
    return `Legs ${g.pids.map(p => s.players[p].legs).join(':')} · Rest ${g.pids.map(p => s.players[p].rest).join(' / ')}`;
  }
  return `${g.visits.length} Aufnahmen`;
}

function card(l: LiveGame) {
  const g = l.g, cur = currentPlayer(g);
  const x = g.type === 'x01' ? x01State(g) : null, c = g.cfg as X01Cfg;
  return html`<button class="card lcard" @click=${() => openLive(l.id)}>
    <div class="lg"><span class="livedot"></span> LIVE · ${ctx(l)} · ${GN[g.type]}${x ? ` ${c.start} · Leg ${x.leg + 1}` : ''}</div>
    <div class="lrows">${g.pids.map(p => html`<div class="lrow ${p === cur ? 'cur' : ''}"><span class="n">${nm(g, p)}</span>
      ${x ? html`<span class="legs" title="gewonnene Legs">${x.players[p].legs} ${c.legs > 1 ? 'Legs' : ''}</span><span class="rest">${x.players[p].rest}</span>` : nothing}</div>`)}</div>
    <div class="mut small">${x ? '' : liveLine(g) + ' · '}zuletzt ${since(l.updatedAt)}</div></button>`;
}

export function liveView() {
  const l = U.lv ? S.live.find(x => x.id === U.lv) : null;
  if (U.lv && l) {
    return html`<div class="head"><div><button class="lnk" @click=${() => { U.lv = null; rerender(); }}>← Alle laufenden Spiele</button>
        <div class="mut small"><span class="livedot"></span> LIVE · ${ctx(l)} · aktualisiert ${since(l.updatedAt)}</div></div></div>
      <div class="liveview">${liveBoard(l.g)}</div>`;
  }
  if (U.lv && !l) U.lv = null;
  return html`<div class="head"><h2>Live</h2></div>
    ${S.live.length ? html`<p class="mut small">${S.live.length} ${S.live.length === 1 ? 'Spiel läuft' : 'Spiele laufen'} gerade. Antippen für die Detailansicht, alles aktualisiert sich von selbst.</p>
      <div class="lgrid">${S.live.map(card)}</div>`
      : html`<p class="card">Gerade läuft kein Spiel. Sobald irgendwo im Verein ein Turnier- oder Trainingsspiel gezählt wird, erscheint es hier. Spiele „nur zum Spaß“ werden nicht angezeigt.</p>`}`;
}
