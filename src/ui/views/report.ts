import { html, nothing } from 'lit-html';
import { AT, hitNeed, hitTargetDart, isBullOff, isCo, summarize, wuUnpack } from '../../domain/engine';
import { dartLabel } from '../../domain/darts';
import type { AtcSummary, C80Summary, Game, GameType, Visit, WuCfg, WuHits, X01Cfg, X01Summary } from '../../domain/types';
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

/** Ergebnis je Spieler mit den Kennzahlen der Spielart (nach dem Spiel und in der Statistik) */
export function gameTable(g: Game, win: string | null, name: (p: string) => string) {
  const sum = summarize(g);
  const hd: Record<GameType, string[]> = { x01: ['3-Dart-Ø', '9-Dart-Ø', '180', '140+', '100+', '80+', 'Checkout-Quote', 'Ø Checkout', 'Höchstes Checkout', 'Bestes Leg'], cri: ['MPR', 'Marks', 'Runden'], atc: ['Trefferquote', 'Darts', 'Durch'], atw: ['Punkte', 'Punkte pro Runde', 'Runden'], bob: ['Punkte', 'Treffer', 'Doppelquote'], hs: ['Punkte', '3-Dart-Ø', 'Höchste', '60+', '80+', '100+/140+/180'], c121: ['Höchster Check', 'Checks', 'Ø Darts/Check', 'Endstand'], c170: ['Checks', 'Quote', 'Ø Darts/Check'], c80: ['Gecheckt', 'Versuche', 'Ø Versuche/Zahl', 'Im 1. Versuch'], wu: ['Punkte', 'Punkte pro Runde', '25', 'Bull', 'Triple', 'Doppel', 'Runden'] };
  const cells = (s: any, pid: string) => {
    if (g.type === 'x01') {
      const x = s as X01Summary, vs = g.visits.filter(v => v.playerId === pid), fins = vs.filter(v => v.finish && v.dartsThrown > 0).map(v => v.restBefore ?? v.score);
      const n80 = vs.filter(v => !v.bust && v.score >= 80 && v.score < 100).length;
      return [fmt((x.pts / x.darts) * 3), fmt(x.f9d ? (x.f9p / x.f9d) * 3 : NaN), String(x.n180), String(x.n140), String(x.n100), String(n80),
        x.coD ? fmt((x.coH / x.coD) * 100, 0) + ' %' : '–', fins.length ? fmt(fins.reduce((a, b) => a + b, 0) / fins.length, 1) : '–',
        fins.length ? String(Math.max(...fins)) : '–', x.best ? x.best + ' Darts' : '–'];
    }
    if (g.type === 'atw') return [String(s.pts), fmt(s.pts / s.rounds, 2), `${s.rounds} / 21`];
    if (g.type === 'wu') return [String(s.pts), fmt(s.pts / s.rounds, 2), String(s.n25), String(s.nBull), String(s.nT), String(s.nD), `${s.rounds} / ${(g.cfg as WuCfg).rounds}`];
    if (g.type === 'cri') return [fmt(s.marks / s.rounds, 2), String(s.marks), String(s.rounds)];
    if (g.type === 'atc') return [fmt((s.hits / s.darts) * 100, 0) + ' %', String(s.darts), s.fin ? 'ja' : 'nein'];
    if (g.type === 'c121') return [s.best ? String(s.best) : '–', `${s.checks} / ${s.att}`, s.checks ? fmt(s.cDarts / s.checks, 1) : '–', String(s.top)];
    if (g.type === 'c170') return [`${s.checks} / ${s.att}`, s.att ? fmt((s.checks / s.att) * 100, 0) + ' %' : '–', s.checks ? fmt(s.cDarts / s.checks, 1) : '–'];
    if (g.type === 'c80') return [`${s.n} / ${s.total}`, String(s.visits), s.n ? fmt(s.visits / s.n, 2) : '–', s.n ? fmt((s.first / s.n) * 100, 0) + ' %' : '–'];
    if (g.type === 'hs') return [String(s.pts), fmt(s.darts ? (s.pts / s.darts) * 3 : NaN), String(s.hi), String(s.n60 ?? 0), String(s.n80 ?? 0), `${s.n100} / ${s.n140} / ${s.n180}`];
    return [String(s.score), String(s.hits), fmt((s.hits / s.darts) * 100, 0) + ' %'];
  };
  return html`<div class="card" style="overflow-x:auto"><table class="t stack"><thead><tr><th>Spieler</th>${hd[g.type].map(h => html`<th class="r">${h}</th>`)}</tr></thead>
    <tbody>${g.pids.map(p => html`<tr><td data-l="Spieler">${p === win ? '🏆 ' : ''}${name(p)}</td>${cells(sum[p], p).map((x, i) => html`<td class="r" data-l=${hd[g.type][i]}>${x}</td>`)}</tr>`)}</tbody></table></div>`;
}

/** Check80: Versuche je Zahl eines Spiels */
export function c80Tries(g: Game, name: (p: string) => string) {
  const sum = summarize(g);
  return html`<div class="card" style="margin-top:12px"><h3 class="h3">Versuche je Zahl</h3>${g.pids.map(p => html`<p>${g.pids.length > 1 ? html`<b>${name(p)}:</b> ` : nothing}${((sum[p] as C80Summary).per ?? []).map(([n, t, ok]: [number, number, number]) => `${n} ${ok ? '✓' : '(offen)'} ${t}×`).join(' · ') || '–'}</p>`)}</div>`;
}

/** Around the Clock: gebrauchte Darts je Zahl eines Spiels */
export function atcTries(g: Game, name: (p: string) => string) {
  const sum = summarize(g), need = hitNeed(g), P = g.pids.map(p => ({ p, per: (sum[p] as AtcSummary).per }));
  if (!P.some(x => x.per?.length)) return html`<p class="mut small">Darts je Zahl gibt es nur, wenn jeder Dart einzeln eingetragen oder vom Board erkannt wird.</p>`;
  const rows = AT.filter(n => P.some(x => x.per?.some(r => r[0] === n)));
  return html`<section class="card" style="margin-top:14px"><h3 class="h3">Darts je Zahl</h3>
    <table class="t"><thead><tr><th>Zahl</th>${P.map(x => html`<th class="r">${g.pids.length > 1 ? name(x.p) : 'Darts'}</th>`)}</tr></thead>
      <tbody>${rows.map(n => html`<tr><td><b>${n === 25 ? 'Bull' : n}</b></td>${P.map(x => { const r = x.per?.find(y => y[0] === n); return html`<td class="r">${r ? html`<b>${r[1]}</b>${r[2] < need ? html` <span class="mut small">offen</span>` : nothing}` : '–'}</td>`; })}</tr>`)}</tbody></table>
    <p class="mut small">So viele Darts hat ${need > 1 ? `es für ${need} Treffer` : 'es bis zum Treffer'} gebraucht.${P.some(x => !x.per) ? ' „–“ steht auch, wenn nicht jeder Dart einzeln eingetragen wurde.' : ''}</p></section>`;
}

/** Warmup: von Hand eingetragene Treffer einer Runde */
const wuText = (h: WuHits) => [h.s25 && `${h.s25}× 25`, h.bull && `${h.bull}× Bull`, h.t && 'Triple', h.d && 'Doppel'].filter(Boolean).join(' · ') || '–';

/** Alle Aufnahmen eines Spiels außer X01: je Runde eine Zeile, je Spieler Ziel bzw. Rest und Ergebnis */
export function visitTable(g: Game, name: (p: string) => string) {
  const P = g.pids, per = P.map(p => g.visits.filter(v => v.playerId === p));
  const heads: Record<GameType, [string, string]> = { x01: ['Rest', 'Punkte'], cri: ['Darts', 'Marks'], atc: ['Ziel', 'Treffer'], atw: ['Ziel', 'Punkte'], bob: ['Ziel', 'Treffer'], hs: ['Punkte', 'Summe'], c121: ['Rest', 'Punkte'], c170: ['Rest', 'Punkte'], c80: ['Zahl', 'Ergebnis'], wu: ['Treffer', 'Punkte'] };
  const cells = (vs: Visit[], i: number): [unknown, unknown, string] => {
    const v = vs[i];
    if (g.type === 'cri') return [v.darts?.length ? v.darts.map(dartLabel).join(' · ') : '–', v.score, ''];
    if (g.type === 'wu') return [v.darts?.length ? v.darts.map(dartLabel).join(' · ') : wuText(wuUnpack(v.target)), v.score, v.score ? 'fin' : ''];
    if (g.type === 'atc' || g.type === 'bob') return [v.target != null && v.target < 21 ? dartLabel(hitTargetDart(g, v.target)) : '–', v.score, v.score ? 'fin' : ''];
    if (g.type === 'atw') return [v.target != null ? dartLabel('S' + AT[v.target]) : '–', v.score, v.score ? 'fin' : ''];
    if (g.type === 'hs') return [v.score, vs.slice(0, i + 1).reduce((a, x) => a + x.score, 0), ''];
    if (g.type === 'c80') return [v.target ?? v.restBefore ?? '–', v.finish ? 'Check' : 'Kein Check', v.finish ? 'fin' : ''];
    return [v.restBefore ?? '–', v.finish ? `${v.score} ✓` : v.bust ? 'Bust' : v.score, v.finish ? 'fin' : v.bust ? 'bust' : ''];
  };
  return html`<section class="card report" style="margin-top:14px"><h3 class="h3">Alle Aufnahmen</h3>
    <div class="rtw"><table class="t sbd aufn"><thead><tr><th class="dc"></th>${P.map(p => html`<th colspan="2">${name(p)}</th>`)}</tr>
      <tr><th class="dc">Nr.</th>${P.map(() => heads[g.type].map(h => html`<th class="r">${h}</th>`))}</tr></thead>
    <tbody>${Array.from({ length: Math.max(0, ...per.map(x => x.length)) }, (_, i) => html`<tr><td class="dc">${i + 1}</td>${per.map(vs => {
      if (!vs[i]) return html`<td></td><td></td>`;
      const [x, y, cls] = cells(vs, i);
      return html`<td class="r">${x}</td><td class="r ${cls}">${y}</td>`;
    })}</tr>`)}</tbody></table></div>
    ${isCo(g) ? html`<p class="mut small">✓ = gecheckt. Ein Versuch hat höchstens 9 Darts.</p>` : nothing}</section>`;
}
