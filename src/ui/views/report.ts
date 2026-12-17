import { html, nothing } from 'lit-html';
import { isBullOff } from '../../domain/engine';
import type { Game, Visit, X01Cfg } from '../../domain/types';
import { fmt } from '../../lib/util';
import { U, rerender } from '../core';

/**
 * Ausführliche X01-Auswertung eines Spiels, aufgebaut wie die 3K-Spielstatistik:
 * Scoring, Averages (First 9/12/15/18), Darts und Ø je Leg (Breaks unterstrichen),
 * Checkout-Quote und Checkouts je Leg, Scoreboard Aufnahme für Aufnahme.
 */
export function x01Report(g: Game, name: (p: string) => string, minutes?: number | null) {
  const c = g.cfg as X01Cfg, P = g.pids;
  const legs = [...new Set(g.visits.map(v => v.leg))].sort((a, b) => a - b);
  const of = (p: string, leg?: number) => g.visits.filter(v => v.playerId === p && (leg === undefined || v.leg === leg));
  const legWinner = (l: number) => g.visits.find(v => v.leg === l && v.finish)?.playerId ?? null;
  const starter = (l: number) => P[l % P.length];
  const avg = (vs: Visit[]) => { const d = vs.reduce((a, v) => a + v.dartsThrown, 0); return d ? (vs.reduce((a, v) => a + v.score, 0) / d) * 3 : NaN; };
  /** Ø der ersten n Darts je Leg, über alle Legs */
  const firstN = (p: string, n: number) => avg(legs.flatMap(l => of(p, l).filter(v => !isBullOff(v)).slice(0, n / 3)));
  const band = (p: string, lo: number, hi: number) => of(p).filter(v => !v.bust && v.score >= lo && v.score < hi).length;
  const coLeg = (p: string, l?: number) => { const vs = of(p, l).filter(v => !isBullOff(v)); if (vs.some(v => v.doubleDarts < 0)) return { h: 0, d: 0 }; return { h: vs.filter(v => v.finish).length, d: vs.reduce((a, v) => a + v.doubleDarts, 0) }; };
  const pct = (x: { h: number; d: number }) => (x.d ? fmt((x.h / x.d) * 100, 1) + ' %' : '–');
  const row = (label: string, cells: unknown[]) => html`<tr><td>${label}</td>${cells.map(x => html`<td class="r">${x}</td>`)}</tr>`;
  const tbl = (title: string, head: string[], rows: unknown) => html`<h4>${title}</h4><div class="rtw"><table class="t rt"><thead><tr><th></th>${head.map(h => html`<th class="r">${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const legHead = legs.map(l => String(l + 1));

  const sb = U.repLeg != null && legs.includes(U.repLeg) ? U.repLeg : legs[0];
  const board = (l: number) => {
    const per = P.map(p => of(p, l)), rounds = Math.max(0, ...per.map(x => x.length));
    let darts = 0;
    return html`<div class="rtw"><table class="t sbd"><thead><tr>${P.map((p, i) => html`${i ? html`<th class="dc"></th>` : nothing}<th colspan="2" class=${legWinner(l) === p ? 'w' : ''}>${name(p)}</th>`)}</tr>
      <tr>${P.map((_, i) => html`${i ? html`<th class="dc">Darts</th>` : nothing}<th class="r">Punkte</th><th class="r">Rest</th>`)}</tr></thead>
      <tbody><tr>${P.map((_, i) => html`${i ? html`<td class="dc"></td>` : nothing}<td></td><td class="r">${c.start}</td>`)}</tr>
      ${Array.from({ length: rounds }, (_, r) => {
        darts += 3;
        return html`<tr>${P.map((_, i) => {
          const v = per[i][r];
          const cell = !v ? html`<td></td><td></td>` : isBullOff(v) ? html`<td class="r fin">Bull</td><td class="r fin">✓</td>`
            : html`<td class="r ${v.finish ? 'fin' : v.bust ? 'bust' : ''}">${v.bust ? 'Bust' : v.score}</td><td class="r ${v.finish ? 'fin' : ''}">${v.finish ? 0 : (v.restBefore ?? 0) - (v.bust ? 0 : v.score)}</td>`;
          return html`${i ? html`<td class="dc">${darts}</td>` : nothing}${cell}`;
        })}</tr>`;
      })}</tbody></table></div>`;
  };

  return html`<section class="card report">
    <div class="mut small">${c.start} ${c.dout ? 'Double Out' : 'Single Out'} · Best of ${c.legs * 2 - 1} Legs${minutes ? ` · Dauer ${minutes} Min.` : ''}</div>
    ${tbl('Scoring', ['60+', '80+', '100+', '140+', '180'], P.map(p => row(name(p), [band(p, 60, 80), band(p, 80, 100), band(p, 100, 140), band(p, 140, 180), band(p, 180, 181)])))}
    ${tbl('Averages', ['Ø', 'First 9', 'First 12', 'First 15', 'First 18'], P.map(p => row(name(p), [avg(of(p)), firstN(p, 9), firstN(p, 12), firstN(p, 15), firstN(p, 18)].map(x => (Number.isFinite(x) ? fmt(x) : '–')))))}
    ${tbl('Darts je Leg', legHead, P.map(p => row(name(p), legs.map(l => { const d = of(p, l).reduce((a, v) => a + v.dartsThrown, 0); return legWinner(l) === p ? html`<b>${d}</b>` : html`<span class="mut">(${d})</span>`; }))))}
    ${tbl('Ø je Leg', legHead, P.map(p => row(name(p), legs.map(l => { const a = avg(of(p, l)); const brk = legWinner(l) === p && starter(l) !== p;
      return html`<span class=${brk ? 'legbrk' : ''} title=${brk ? 'Break: Leg gegen den Anwurf gewonnen' : ''}>${Number.isFinite(a) ? fmt(a) : '–'}</span>`; }))))}
    ${tbl('Checkout-Quote', ['Gesamt', ...legHead], P.map(p => row(name(p), [html`<b>${pct(coLeg(p))}</b>`, ...legs.map(l => pct(coLeg(p, l)))])))}
    ${tbl('Checkouts je Leg', legHead, P.map(p => row(name(p), legs.map(l => { const v = of(p, l).find(x => x.finish); return v ? (isBullOff(v) ? 'Bull' : v.restBefore ?? '') : '–'; }))))}
    <p class="mut small">Unterstrichen = Break (Leg gegen den Anwurf gewonnen). Darts in Klammern = Leg verloren.</p>
    <h4>Scoreboard</h4>
    <div class="seg">${legs.map(l => html`<button class=${sb === l ? 'on' : ''} @click=${() => { U.repLeg = l; rerender(); }}>Leg ${l + 1}</button>`)}</div>
    ${sb !== undefined ? board(sb) : nothing}
  </section>`;
}
