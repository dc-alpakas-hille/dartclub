/** Karte „Fortschritt“ in der Statistik: Verlauf je Woche oder Monat und Vergleich früher/zuletzt. */
import { html, nothing } from 'lit-html';
import { PROGRESS, buckets, progress, seasonProgress, type Bucket, type PMetric, type Step } from '../../domain/progress';
import type { Rec } from '../../domain/stats';
import type { AtcSummary, GameType } from '../../domain/types';
import { MONTHS, addDays, dShort, fmt, parseYmd } from '../../lib/util';
import { S } from '../../data/store';
import { U, rerender } from '../core';

const GROUPS: Partial<Record<GameType, [string, string, (r: Rec) => boolean][]>> = {
  // Liga, Autodarts und App nie mischen: Wechselt nur der Anteil, sähe das sonst wie ein Fortschritt aus
  x01: [['liga', 'Liga', r => r.source === 'liga'], ['auto', 'Autodarts', r => r.source === 'auto'], ['app', 'Training und Turniere', r => r.source === 'train' || r.source === 'tour']],
  atc: ([['S', 'Ganzes Segment'], ['E', 'Nur Single'], ['D', 'Nur Doppel'], ['T', 'Nur Triple']] as const).map(([v, n]) => [v, n, r => ((r.s as AtcSummary).v ?? 'S') === v]),
};
/** Darunter ist ein Punkt nur grob und wird hohl gezeichnet */
const FEW_DARTS = 150;
const when = (b: Bucket, by: Step) => (by === 'month' ? `${MONTHS[parseYmd(b.from).getMonth()]} ${b.from.slice(0, 4)}` : `Woche ${dShort(b.from)}–${dShort(addDays(b.from, 6))}`);
const dYear = (s: string) => dShort(s) + s.slice(2, 4);
let view: { b: Bucket[]; m: PMetric; by: Step } | null = null;

/** all: alle Einträge des Spielers zur Spielart, unabhängig vom gewählten Zeitraum */
export function progressCard(t: GameType, all: Rec[]) {
  view = null;
  const p = (U.prog ??= {}) as { src?: string; m?: string; by?: Step; cmp?: 'half' | 'season' };
  const groups = (GROUPS[t] ?? []).map(([k, n, f]) => ({ k, n, l: all.filter(f) })).filter(g => g.l.length);
  const grp = groups.find(g => g.k === p.src) ?? [...groups].sort((a, b) => b.l.length - a.l.length)[0], l = grp?.l ?? all;
  if (!l.length) return nothing;
  const ms = PROGRESS[t].filter(m => !(m.noLiga && grp?.k === 'liga')), m = ms.find(x => x.k === p.m) ?? ms[0];
  const long = +parseYmd(l[l.length - 1].date) - +parseYmd(l[0].date) > 120 * 864e5, by = p.by ?? (long ? 'month' : 'week');
  const b = buckets(l, m, by), sp = grp?.k === 'liga' ? seasonProgress(l, m, S.seasons ?? []) : null, val = (n: number) => fmt(n, m.dec) + m.unit;
  // Ohne genug Spieltage in beiden Saisons ist der Vergleich der Hälften aussagekräftiger
  const cmp = sp ? p.cmp ?? (sp.r.state === 'few' ? 'half' : 'season') : 'half', bySeason = cmp === 'season', r = bySeason ? sp!.r : progress(l, m);
  const [tb, tn] = !bySeason ? ['Früher', 'Zuletzt'] : sp!.current ? ['Vorsaison', 'Diese Saison'] : ['Saison davor', 'Letzte Saison'];
  view = { b, m, by };
  const seg = (cur: string, vals: [string, string][], set: (v: string) => void) => html`<div class="seg">${vals.map(([v, n]) => html`<button class=${cur === v ? 'on' : ''} aria-pressed=${cur === v} @click=${() => { set(v); rerender(); }}>${n}</button>`)}</div>`;
  const half = (title: string, h: { from: string; to: string; value: number; days: number }) => html`<div><dt>${title}</dt><dd class="num">${val(h.value)}</dd><small class="mut">${dYear(h.from)}–${dYear(h.to)}, ${h.days} Tage</small></div>`;
  return html`<section class="card prog" style="margin-top:14px"><h3 class="h3">Fortschritt</h3>
    ${groups.length > 1 ? seg(grp!.k, groups.map(g => [g.k, g.n]), v => { p.src = v; }) : nothing}
    ${ms.length > 1 ? seg(m.k, ms.map(x => [x.k, x.label]), v => { p.m = v; }) : nothing}
    ${sp ? seg(cmp, [['season', 'Saison gegen Saison'], ['half', 'Früher gegen zuletzt']], v => { p.cmp = v as 'half' | 'season'; }) : nothing}
    ${r.state === 'few' ? html`<p class="verdict">Noch zu früh für ein Urteil</p>
        <p class="mut small">Es fehlen noch ${r.missing} ${r.missing === 1 ? 'Tag' : 'Tage'} mit Spielen${bySeason ? ` (${r.side === 'now' ? tn : tb})` : groups.length > 1 ? ` (${grp!.n})` : ''}.</p>`
      : html`<p class="verdict ${r.state}">${{ better: '▲ Klarer Fortschritt', worse: bySeason ? '▼ Schwächer als in der Saison davor' : '▼ Zuletzt schwächer', same: '● Kein klarer Unterschied' }[r.state]}</p>
        <dl>${half(tb, r.before)}${half(tn, r.now)}</dl>
        <p class="mut small">Unterschied ${r.diff < 0 ? '−' : '+'}${val(Math.abs(r.diff))}. Bei diesen Schwankungen ist er erst ab etwa ${val(r.need)} mehr als Zufall.</p>`}
    ${b.length ? html`<div class="ctl">${seg(by, [['week', 'Wochen'], ['month', 'Monate']], v => { p.by = v as Step; })}</div>
      <div class="fig"><svg id="pg" role="img" aria-label=${`${m.label} je ${by === 'month' ? 'Monat' : 'Woche'}, Werte in der Tabelle darunter`}></svg></div>
      <p class="small" id="pgv" aria-live="polite"></p>
      <details><summary>Werte als Tabelle</summary><table class="t"><thead><tr><th>${by === 'month' ? 'Monat' : 'Woche'}</th><th class="r">${m.label}</th><th class="r">Spiele</th><th class="r">Darts</th></tr></thead>
        <tbody>${[...b].reverse().map(x => html`<tr><td>${when(x, by)}</td><td class="r"><b>${val(x.value)}</b></td><td class="r">${x.games}</td><td class="r">${fmt(x.darts, 0)}</td></tr>`)}</tbody></table></details>` : nothing}
    <p class="mut small">Alle Spiele, unabhängig vom Zeitraum oben. ${bySeason ? `Verglichen werden alle Spieltage der beiden Saisons, auch wenn sich Liga oder Mannschaft geändert haben.` : 'Verglichen wird die neuere Hälfte der Tage mit Spielen mit der älteren.'}${m.low ? ' Weniger ist besser.' : ''}${b.some(x => x.darts < FEW_DARTS) ? ` Hohle Punkte beruhen auf weniger als ${FEW_DARTS} Darts.` : ''}</p></section>`;
}

/** Zeichnet den Verlauf; Antippen oder Überfahren zeigt den Wert unter dem Diagramm */
export function drawProgress() {
  const s = document.getElementById('pg'), out = document.getElementById('pgv');
  if (!s || !out || !view) return;
  const { b, m, by } = view, W = s.clientWidth, H = s.clientHeight;
  if (!W) return;
  const pl = 46, pr = 18, pt = 14, pb = 30, vals = b.map(x => x.value), lo = Math.min(...vals), hi = Math.max(...vals), pd = (hi - lo) * 0.15 || 1;
  const xs = b.map(x => +parseYmd(x.from)), x0 = xs[0], x1 = xs[xs.length - 1];
  const X = (x: number) => (x1 === x0 ? (pl + W - pr) / 2 : pl + 8 + ((x - x0) / (x1 - x0)) * (W - pl - pr - 8)), Y = (y: number) => pt + (1 - (y - lo + pd) / (hi - lo + 2 * pd)) * (H - pt - pb);
  const lab = (x: Bucket) => (by === 'month' ? `${MONTHS[parseYmd(x.from).getMonth()].slice(0, 3)} ${x.from.slice(2, 4)}` : dYear(x.from));
  let h = (hi > lo ? [lo, (lo + hi) / 2, hi] : [lo]).map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${fmt(v, m.dec)}</text>`).join('');
  h += `<path d="${b.map((x, i) => `${i ? 'L' : 'M'}${X(xs[i])} ${Y(x.value)}`).join('')}" fill="none" stroke="var(--a)" stroke-width="2" stroke-linejoin="round"/>`;
  h += b.map((x, i) => `<circle cx="${X(xs[i])}" cy="${Y(x.value)}" r="4.5" fill="${x.darts < FEW_DARTS ? 'var(--card)' : 'var(--a)'}" stroke="var(--a)" stroke-width="2"/>`).join('');
  h += b.length > 1 ? `<text x="${pl}" y="${H - 8}" font-size="12" fill="var(--mut)">${lab(b[0])}</text><text x="${W - pr}" y="${H - 8}" font-size="12" text-anchor="end" fill="var(--mut)">${lab(b[b.length - 1])}</text>`
    : `<text x="${X(x0)}" y="${H - 8}" font-size="12" text-anchor="middle" fill="var(--mut)">${lab(b[0])}</text>`;
  s.innerHTML = h + `<circle id="pgs" r="8" fill="none" stroke="var(--ink)" stroke-width="2"/>`;
  const mark = s.querySelector('#pgs')!;
  const pick = (i: number) => {
    const x = b[i];
    mark.setAttribute('cx', String(X(xs[i]))); mark.setAttribute('cy', String(Y(x.value)));
    out.textContent = `${when(x, by)}: ${fmt(x.value, m.dec)}${m.unit} aus ${x.games} ${x.games === 1 ? 'Spiel' : 'Spielen'}, ${fmt(x.darts, 0)} Darts`;
  };
  s.onpointermove = s.onpointerdown = e => {
    const px = e.clientX - s.getBoundingClientRect().left;
    pick(xs.reduce((a, x, i) => (Math.abs(X(x) - px) < Math.abs(X(xs[a]) - px) ? i : a), 0));
  };
  pick(b.length - 1);
}
