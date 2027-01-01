import { html, nothing } from 'lit-html';
import { METRIC, atcNumbers, atwNumbers, dartsByPeriod, dartsIn, markedLeg, avg3, c80Numbers, coParts, coRate, gamesIn, highPerGame, kpis, regression, sumOf, type Kpi, type LegMark, type PeriodKey, type Rec, type Source, type Thrown } from '../../domain/stats';
import type { AtcSummary, GameType, X01Summary } from '../../domain/types';
import { S, active, deleteGame, inClubLists, inNormalStats, isAdmin, loadGameDetail, me, ownPlayers, player, pname, toggleAd, withAd, type Player } from '../../data/store';
import { winnerOf } from '../../domain/engine';
import { atcTries, c80Tries, gameTable, visitTable, x01Report } from './report';
import { WD, addDays, dLong, dShort, fmt, parseYmd, today } from '../../lib/util';
import { U, confirm, rerender, toast } from '../core';
import { addOwn, countPrivateToggle, editOwn } from '../players';
import { GN } from './training';
import { gameHeat, heatCard } from './heat';
import { bestPage, extGamePage } from './best';
import { drawProgress, progressCard } from './progress';

const LIGA_KEY = 'dartclub.liga';
const withLiga = () => { try { return localStorage.getItem(LIGA_KEY) === '1'; } catch { return false; } };

/** Einträge eines Spielers: Training/Turniere aus games, Liga aus liga_stats. club: für Vereinslisten, ohne ausgeblendete Spiele.
 *  only 'own': nur Spiele mit eigenen Spielern (private Statistik). every: auch Spiele ohne Wert in der Hauptkennzahl (z. B. 121 ohne Check) */
export function recs(pid: string, type: GameType, from: string, only?: 'liga' | 'train' | 'auto' | 'own', club = false, every = false): Rec[] {
  const out: Rec[] = [];
  if (only !== 'liga' && only !== 'auto') for (const g of S.games) {
    if (g.type !== type || g.date < from || !g.pl[pid] || !g.inStats || (only === 'own' ? !g.priv : !(club ? inClubLists : inNormalStats)(pid, g))) continue;
    const s = g.pl[pid].summary;
    out.push({ date: g.date, type, source: (g.source === 'tournament' ? 'tour' : 'train') as Source, s, y: METRIC[type].v(s), gameId: g.id });
  }
  if (type === 'x01' && (only === 'auto' || (only !== 'liga' && only !== 'own' && withAd())) && !(club && player(pid)?.hideAd)) for (const a of S.ad ?? []) {
    if (a.playerId !== pid || a.date < from) continue;
    out.push({ date: a.date, type, source: 'auto', s: a.summary, y: METRIC.x01.v(a.summary), label: `gegen ${a.opponent ?? 'Gegner'}${a.legs ? ' · ' + a.legs : ''}`, extId: a.id });
  }
  if (type === 'x01' && (only === 'liga' || (!only && withLiga()))) for (const l of S.liga) {
    if (l.playerId !== pid || l.date < from) continue;
    out.push({ date: l.date, type, source: 'liga', s: l.summary, y: METRIC.x01.v(l.summary), label: l.label ?? undefined, extId: l.id, teamId: l.teamId, games: l.games });
  }
  return out.filter(r => every || Number.isFinite(r.y)).sort((a, b) => a.date.localeCompare(b.date));
}

/** Alle geworfenen Darts eines Spielers über alle Spielarten, auch aus Spielen ohne Wertung (z. B. 121 ohne Check).
 *  own: nur Spiele mit eigenen Spielern. Im Ligadoppel liefert 3K nur die Darts des Paars, davon zählt die Hälfte. */
function thrown(pid: string, own: boolean): Thrown[] {
  const out: Thrown[] = [];
  for (const g of S.games) if (g.pl[pid] && g.inStats && (own ? g.priv : inNormalStats(pid, g)))
    out.push({ date: g.date, darts: dartsIn(g.type, g.pl[pid].summary), source: g.source === 'tournament' ? 'tour' : 'train' });
  if (!own) {
    for (const a of S.ad ?? []) if (a.playerId === pid) out.push({ date: a.date, darts: dartsIn('x01', a.summary), source: 'auto' });
    for (const l of S.liga) if (l.playerId === pid) out.push({ date: l.date, darts: dartsIn('x01', l.summary), source: 'liga' });
    for (const g of S.ligaGames ?? []) if (g.kind === 'doppel' && g.players.includes(pid)) out.push({ date: g.date, darts: Math.round(dartsIn('x01', g.s) / 2), source: 'liga' });
  }
  return out.filter(t => t.darts > 0);
}
const PERIODS: [PeriodKey, string][] = [['day', 'Heute'], ['week', 'Diese Woche'], ['month', 'Dieser Monat'], ['year', 'Dieses Jahr'], ['all', 'Gesamt']];
/** Geworfene Darts nach Tag, Woche, Monat, Jahr und gesamt; unabhängig von Spielart und Zeitraum darunter */
function thrownCard(pid: string, own: boolean) {
  const l = thrown(pid, own), n = dartsByPeriod(l, today());
  const src = ([['train', 'Training'], ['tour', 'Turniere'], ['liga', 'Liga'], ['auto', 'Autodarts']] as [Source, string][])
    .map(([k, lab]) => [lab, l.reduce((a, t) => a + (t.source === k ? t.darts : 0), 0)] as const).filter(([, d]) => d);
  const dbl = !own && (S.ligaGames ?? []).some(g => g.kind === 'doppel' && g.players.includes(pid));
  return html`<section class="card thrown"><h3 class="h3">Geworfene Darts</h3>
    <dl>${PERIODS.map(([k, lab]) => html`<div><dt>${lab}</dt><dd class="num">${fmt(n[k], 0)}</dd></div>`)}</dl>
    <p class="mut small">${l.length ? html`Alle Spielarten seit ${dLong(l.reduce((a, t) => (t.date < a ? t.date : a), l[0].date))}: ${src.map(([lab, d]) => `${lab} ${fmt(d, 0)}`).join(' · ')}.${dbl ? ' Im Ligadoppel zählt die Hälfte der Darts des Paars.' : ''} ` : ''}Spiele „Nur zum Spaß“ zählen nicht mit.</p></section>`;
}

const st = () => (U.st ??= { p: null as string | null, /** Statistik „Eigene Spieler“ und wer dort gewählt ist */ own: false, op: null as string | null, t: 'x01' as GameType, per: 90 });
/** Spieler, dessen Statistik gerade zu sehen ist */
const cur = (): string | null => (st().own ? st().op : st().p);
const vs = () => (U.vs ??= { on: false, src: 'all' as 'all' | Source, sort: 0, dir: -1 });

// ------------------------------------------------------------------ Vereinsstatistik: alle Spieler nebeneinander
interface VCol { l: string; v: (l: Rec[]) => number; f?: (n: number) => string; low?: boolean; sub?: (l: Rec[]) => string }
const num = (s: string) => { const m = s.replace(/\./g, '').replace(',', '.').match(/-?\d+(\.\d+)?/); return m ? parseFloat(m[0]) : NaN; };
/** X01 mit allen Einzelwerten, sonst die Kennzahlen des Spiels als Spalten */
function vereinCols(t: GameType, sample: Rec[]): VCol[] {
  if (t === 'x01') {
    const X = (l: Rec[]) => l.map(r => r.s as X01Summary);
    return [
      { l: '3-Dart-Ø', v: avg3 },
      { l: '9-Dart-Ø', v: l => { const d = sumOf(l, 'f9d'); return d ? (sumOf(l, 'f9p') / d) * 3 : NaN; } },
      { l: 'Checkout-Quote', v: coRate, f: n => fmt(n, 0) + ' %', sub: l => { const c = coParts(l); return `${c.hit}/${c.darts}`; } },
      { l: 'Höchstes Checkout', v: l => Math.max(0, ...X(l).map(s => s.hi || 0)) || NaN, f: n => fmt(n, 0) },
      { l: '180', v: l => sumOf(l, 'n180'), f: n => fmt(n, 0) },
      { l: '140+', v: l => sumOf(l, 'n140'), f: n => fmt(n, 0) },
      { l: '100+', v: l => sumOf(l, 'n100'), f: n => fmt(n, 0) },
      { l: 'Bestes Leg', v: l => Math.min(Infinity, ...X(l).map(s => s.best || Infinity)), f: n => Number.isFinite(n) ? fmt(n, 0) + ' Darts' : '–', low: true },
    ];
  }
  // Kennzahlen des Spiels (Beschriftung aus kpis), sortiert nach der ersten Zahl im Wert
  return kpis(t, sample, fmt).map((k, i) => ({ l: k.label, v: l => num(kpis(t, l, fmt)[i]?.value ?? ''), f: undefined as any, txt: i } as VCol & { txt: number }));
}

function vereinView(t: GameType, from: string) {
  const v = vs(), M = METRIC[t];
  const src: [string, string][] = [['all', 'Alle'], ['train', 'Training'], ['tour', 'Turniere'], ...(t === 'x01' ? [['liga', 'Liga'], ['auto', 'Autodarts']] as [string, string][] : [])];
  if ((v.src === 'liga' || v.src === 'auto') && t !== 'x01') v.src = 'all';
  const ps = active().filter(p => p.kind !== 'gast');
  const rows = ps.map(p => {
    let l = t === 'x01' && (v.src === 'liga' || v.src === 'auto') ? recs(p.id, t, from, v.src, true) : recs(p.id, t, from, v.src === 'all' ? undefined : 'train', true);
    if (v.src === 'all' && t === 'x01' && !withLiga()) l = [...l, ...recs(p.id, t, from, 'liga', true)].sort((a, b) => a.date.localeCompare(b.date));
    if (v.src === 'train' || v.src === 'tour') l = l.filter(r => r.source === v.src);
    return { p, l };
  }).filter(r => r.l.length);
  const sample = rows[0]?.l ?? [];
  const cols = vereinCols(t, sample);
  const val = (r: { l: Rec[] }, i: number) => i < 0 ? r.l.length : cols[i].v(r.l);
  const sc = Math.min(v.sort, cols.length - 1);
  const lowFirst = sc >= 0 && (cols[sc].low || (t === 'c80' && sc === 0));
  rows.sort((a, b) => {
    const x = val(a, sc), y = val(b, sc), fx = Number.isFinite(x), fy = Number.isFinite(y);
    if (fx !== fy) return fx ? -1 : 1;
    return (lowFirst ? -v.dir : v.dir) * (y - x) * -1 || a.p.name.localeCompare(b.p.name);
  });
  const show = (r: { l: Rec[] }, i: number) => {
    if (t !== 'x01') return kpis(t, r.l, fmt)[i]?.value ?? '–';
    const n = cols[i].v(r.l);
    return Number.isFinite(n) ? html`${(cols[i].f ?? (x => fmt(x)))(n)}${cols[i].sub ? html` <span class="mut small">(${cols[i].sub!(r.l)})</span>` : nothing}` : '–';
  };
  const th = (i: number, l: string) => html`<th class="r"><button class="th" @click=${() => { if (v.sort === i) v.dir = -v.dir; else { v.sort = i; v.dir = -1; } rerender(); }}>${l}${sc === i ? (v.dir < 0 ? ' ▾' : ' ▴') : ''}</button></th>`;
  return html`<div class="ctl"><div class="seg">${src.map(([k, l]) => html`<button class=${v.src === k ? 'on' : ''} @click=${() => { v.src = k as any; rerender(); }}>${l}</button>`)}</div></div>
    <p class="mut small">${rows.length} Spieler mit ${GN[t]}-Einheiten im Zeitraum${t === 'x01' && v.src === 'all' ? ', inkl. Ligaspiele aus 3K' : ''}. Spaß-Spiele zählen nicht.${t === 'x01' ? ' Autodarts-Spiele (501 gegen echte Gegner) zählen mit, wenn der Spieler sein Konto unter Konto verbunden hat und der Schalter „Autodarts einbeziehen“ an ist. Die Checkout-Quote kommt aus App- und Autodarts-Spielen, weil 3K keine Darts aufs Doppel liefert.' : ''} Spaltenkopf antippen zum Sortieren.${ps.some(p => p.hideTraining || p.hideAd) ? ' Ausgeblendete Trainings- und Autodarts-Spiele zählen hier nicht mit.' : ''}</p>
    ${rows.length ? html`<div class="card lgwrap"><table class="t lgt vt"><thead><tr><th class="r">#</th><th>Spieler</th>${th(-1, 'Einheiten')}${cols.map((c, i) => th(i, c.l))}</tr></thead>
      <tbody>${rows.map((r, k) => html`<tr class=${r.p.id === S.who?.player ? 'ours' : ''}><td class="r">${k + 1}</td><td><button class="lnk" @click=${() => { st().p = r.p.id; v.on = false; rerender(); }}>${r.p.name}</button></td>
        <td class="r">${r.l.length}</td>${cols.map((_, i) => html`<td class="r">${show(r, i)}</td>`)}</tr>`)}</tbody></table></div>`
      : html`<p class="card">Keine Einheiten im Zeitraum.</p>`}
    ${rows.length ? html`<p class="mut small">Sortiert nach ${sc < 0 ? 'Einheiten' : cols[sc].l}. ${M.unit} ist die Hauptkennzahl für ${GN[t]}. Namen antippen für die Einzelstatistik.</p>` : nothing}`;
}

/** Alle Spiele für die Karte „Fortschritt“; Liga und Autodarts immer dabei, weil die Karte sie getrennt zeigt */
const progRecs = (pid: string, t: GameType, own: boolean): Rec[] => (own ? recs(pid, t, '0000', 'own', false, true)
  : [...recs(pid, t, '0000', 'train', false, true).filter(r => r.source !== 'auto'), ...(t === 'x01' ? [...recs(pid, t, '0000', 'auto'), ...recs(pid, t, '0000', 'liga')] : [])]);

let ro: ResizeObserver | null = null;
function drawChart() {
  const s = document.getElementById('ch') as SVGSVGElement | null;
  if (!s) return;
  const q = st(), from = q.per ? addDays(today(), -q.per) : '0000', l = recs(cur()!, q.t, from, q.own ? 'own' : undefined), M = METRIC[q.t as GameType];
  const W = s.clientWidth, H = s.clientHeight;
  if (!W || !l.length) { s.innerHTML = ''; return; }
  const pl = 46, pr = 14, pt = 14, pb = 30;
  const xs = l.map(p => +parseYmd(p.date)), x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...l.map(p => p.y)), y1 = Math.max(...l.map(p => p.y));
  const pd = (y1 - y0) * 0.15 || 1; y0 -= pd; y1 += pd;
  const X = (x: number) => pl + ((x - x0) / (x1 - x0 || 1)) * (W - pl - pr), Y = (y: number) => pt + (1 - (y - y0) / (y1 - y0)) * (H - pt - pb);
  let h = [y0 + pd, (y0 + y1) / 2, y1 - pd].map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${fmt(v, M.dec)}</text>`).join('');
  const r = W < 520 ? 3 : 4;
  h += l.map(p => { const cx = X(+parseYmd(p.date)), cy = Y(p.y);
    if (p.source === 'auto') return `<path d="M${cx} ${cy - r - 1.5}L${cx + r + 1.5} ${cy}L${cx} ${cy + r + 1.5}L${cx - r - 1.5} ${cy}Z" fill="var(--b, #3b82f6)" opacity=".7"/>`;
    return p.source === 'liga' ? `<rect x="${cx - r - 1}" y="${cy - r - 1}" width="${2 * r + 2}" height="${2 * r + 2}" fill="var(--y)" opacity=".85"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--g)" opacity=".55"/>`; }).join('');
  const rg = regression(l);
  if (rg) { const ya = rg.a + rg.b * (x0 / 864e5), yb = rg.a + rg.b * (x1 / 864e5); h += `<line x1="${X(x0)}" y1="${Y(ya)}" x2="${X(x1)}" y2="${Y(yb)}" stroke="var(--r)" stroke-width="3" stroke-linecap="round"/>`; }
  h += `<text x="${pl}" y="${H - 8}" font-size="12" fill="var(--mut)">${dShort(l[0].date)}</text><text x="${W - pr}" y="${H - 8}" font-size="12" text-anchor="end" fill="var(--mut)">${dShort(l[l.length - 1].date)}</text>`;
  s.innerHTML = h;
}
export function afterStatRender() {
  ro?.disconnect();
  const draw = () => { drawChart(); drawProgress(); }, els = ['ch', 'pg'].map(id => document.getElementById(id)).filter(e => e !== null);
  if (!els.length) return;
  ro = new ResizeObserver(draw); els.forEach(e => ro!.observe(e)); draw();
}

async function delGame(id: string, date: string) {
  const g = S.games.find(x => x.id === id);
  const who = g ? Object.keys(g.pl).map(p => player(p)?.name ?? '?').join(', ') : '';
  if (!await confirm('Spiel löschen?', `${GN[g?.type ?? 'x01']} vom ${dShort(date)}${who ? ' mit ' + who : ''}. Das Spiel verschwindet für alle Beteiligten aus der Statistik${g?.tournamentId ? ' und das Turnierergebnis wird zurückgesetzt' : ''}. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', true)) return;
  try { await deleteGame(id); toast('Spiel gelöscht'); rerender(); } catch (e) { toast((e as Error).message); }
}

/** Legs eines Spielers in einem App-Spiel (Ausbullen zählt nicht als Leg mit Darts oder Finish) */
const legsIn = (g: import('../../domain/types').Game, pid: string) => [...new Set(g.visits.map(v => v.leg))].sort((a, b) => a - b).map(leg => {
  const vs = g.visits.filter(v => v.leg === leg && v.playerId === pid), f = vs.find(v => v.finish && v.dartsThrown > 0);
  return { leg, d: vs.reduce((a, v) => a + v.dartsThrown, 0), w: !!f, co: f?.restBefore ?? null };
});
export async function openReport(id: string, names?: Record<string, string>, mark?: LegMark) {
  const y = scrollY;
  try { U.rep = { ...(await loadGameDetail(id)), names }; U.repY = y; const legs = mark ? legsIn(U.rep.g, cur()!) : []; U.repLeg = legs[markedLeg(legs, mark) ?? -1]?.leg ?? null; rerender(); scrollTo(0, 0); } catch (e) { toast((e as Error).message); }
}
/** Zurück aus einem Spiel: wieder an die Stelle der Liste, an der es angetippt wurde */
const leave = () => { U.rep = null; U.ext = null; rerender(); scrollTo(0, U.repY ?? 0); };
/** Spiel aus der Liste öffnen: App-Spiele mit allen Aufnahmen, Autodarts und Liga aus den übernommenen Werten */
function openRec(r: Rec, mark?: LegMark) {
  if (r.gameId) return void openReport(r.gameId, undefined, mark);
  U.repY = scrollY; U.ext = r.extId; U.extMark = mark ?? null; rerender(); scrollTo(0, 0);
}
/** Kennzahl-Kachel; gehört der Wert zu einem Spiel, öffnet Antippen dieses Spiel (bei mehreren Werten jeder das eigene) */
function kpiCard(k: Kpi) {
  if (!k.open?.length) return html`<div class="card kpi"><span>${k.label}</span><div class="num">${k.value}</div></div>`;
  const one = k.open.length === 1 ? k.open[0] : null;
  return html`<div class="card kpi ${one ? 'open' : ''}" @click=${() => { if (one) openRec(one.rec, one.leg); }}><span>${k.label} ›</span>
    <div class="num">${k.open.map((o, i) => html`${i ? ' · ' : ''}<button title="Spielstatistik anzeigen" @click=${(e: Event) => { e.stopPropagation(); openRec(o.rec, o.leg); }}>${o.text}</button>`)}</div></div>`;
}
/** Ausführliche Auswertung eines gespeicherten Spiels (aus Statistik oder Turnier geöffnet) */
export function reportPage(back: string, sub = '') {
  const { g, minutes, names } = U.rep as { g: import('../../domain/types').Game; minutes: number | null; names?: Record<string, string> };
  const nm = (p: string) => names?.[p] ?? pname(p);
  const x01 = g.type === 'x01';
  // Mitspieler, die ein anderes Mitglied privat angelegt hat, liefert der Server nicht mit
  const partial = S.games.find(x => x.id === g.id)?.priv && !g.pids.some(p => player(p)?.owner);
  const sum = new Map<string, number>(g.pids.map(p => [p, g.visits.filter(v => v.playerId === p && v.finish).length]));
  return html`<div class="head"><div><button class="lnk" @click=${leave}>← ${back}</button>
    <h2>${x01 ? g.pids.map(p => `${nm(p)} ${sum.get(p)}`).join(' : ') : `${GN[g.type]} · ${g.pids.map(nm).join(', ')}`}</h2><div class="mut small">${sub ? sub + ' · ' : ''}${dShort(g.startedAt.slice(0, 10))}${!x01 && minutes ? ` · Dauer ${minutes} Min.` : ''}</div></div></div>
    ${partial ? html`<p class="mut small">In diesem Spiel hat jemand von außerhalb des Vereins mitgespielt. Die Werte dazu sind privat.</p>` : nothing}
    ${x01 ? x01Report(g, nm, minutes) : html`${gameTable(g, winnerOf(g), nm)}${g.type === 'c80' ? c80Tries(g, nm) : g.type === 'atc' ? atcTries(g, nm) : nothing}${visitTable(g, nm)}`}${gameHeat(g, nm)}`;
}

/** 180er, 140+, 100+ … im Schnitt pro Spiel */
function highTable(t: GameType, l: Rec[]) {
  const rows = highPerGame(t, l), n = gamesIn(l), part = rows.find(r => r.games < n);
  if (!rows.length) return nothing;
  return html`<section class="card" style="margin-top:14px"><h3 class="h3">Hohe Aufnahmen pro Spiel</h3>
    <table class="t"><thead><tr><th>Aufnahme</th><th class="r">Ø pro Spiel</th><th class="r">Gesamt</th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td><b>${r.label}</b>${r.range ? html` <span class="mut small">${r.range}</span>` : nothing}</td><td class="r"><b>${r.games ? fmt(r.avg, 2) : '–'}</b></td><td class="r">${r.games ? r.total : '–'}</td></tr>`)}</tbody></table>
    <p class="mut small">Aus ${n} ${n === 1 ? 'Spiel' : 'Spielen'} im Zeitraum. Ein Spiel ist die ganze Partie${t === 'x01' ? ' mit allen Legs' : ''}.${part ? ` 80+ und 60+ aus ${part.games} ${part.games === 1 ? 'Spiel' : 'Spielen'}, bei den übrigen fehlen die einzelnen Aufnahmen.` : ''}</p></section>`;
}

/** Hinweis, wenn der Spieler Spiele ausblendet: sich selbst als Erinnerung, anderen als Erklärung für Lücken */
function hiddenNote(p: Player, t: GameType) {
  const what = [p.hideTraining ? 'Trainingsspiele' : '', p.hideAd && t === 'x01' ? 'Autodarts-Spiele' : ''].filter(Boolean).join(' und ');
  if (!what) return nothing;
  return html`<p class="mut small">${p.id === S.who?.player ? `Deine ${what} siehst nur du${p.hideTraining ? ' (gemeinsame Trainingsspiele auch deine Mitspieler)' : ''}. Ändern unter Konto.`
    : `${p.name} hat ${what} ausgeblendet.${p.hideTraining && S.who?.player ? ' Gemeinsame Trainingsspiele siehst du weiterhin.' : ''}`}</p>`;
}

/** Check80: wie viele Versuche jede Zahl gebraucht hat */
function c80Table(l: Rec[]) {
  const rows = c80Numbers(l);
  return html`<section class="card" style="margin-top:14px"><h3 class="h3">Versuche je Zahl</h3>
    ${rows.length ? html`<table class="t"><thead><tr><th>Zahl</th><th class="r">Gecheckt</th><th class="r">Ø Versuche</th><th class="r">1. Versuch</th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td><b>${r.n}</b></td><td class="r">${r.checked} von ${r.played}</td>
        <td class="r" title=${`${r.tries} Versuche`}>${r.checked ? fmt(r.tries / r.checked, 1) : '–'}</td><td class="r">${r.checked ? fmt((r.first / r.checked) * 100, 0) + ' %' : '–'}</td></tr>`)}</tbody></table>
      <p class="mut small">Ø Versuche = alle Versuche auf die Zahl geteilt durch die Checks, auch Versuche, bei denen die Zahl am Ende offen blieb. Ältere Spiele ohne Zähler je Zahl fehlen hier.</p>`
      : html`<p class="mut small">Noch keine Spiele mit Versuchszähler im Zeitraum.</p>`}</section>`;
}

const numLabel = (n: number) => html`<b>${n === 25 ? 'Bull' : n}</b>`;
const AREA = [['S', 'Ganzes Segment'], ['E', 'Nur Single'], ['D', 'Nur Doppel'], ['T', 'Nur Triple']] as const;
/** Around the Clock: wie viele Darts jede Zahl gebraucht hat, getrennt nach Zielfeldern (ein Doppel ist schwerer als das ganze Feld) */
function atcTable(l: Rec[]) {
  const have = AREA.filter(([v]) => atcNumbers(l, v).rows.length), last = [...l].reverse().map(r => r.s as AtcSummary).find(s => s.per?.length)?.v;
  const v = have.some(([x]) => x === U.stArea) ? U.stArea as string : last ?? 'S', { rows, games } = atcNumbers(l, v);
  return html`<section class="card" style="margin-top:14px"><h3 class="h3">Versuche je Zahl</h3>
    ${have.length > 1 ? html`<div class="seg" style="margin:8px 0">${have.map(([x, n]) => html`<button class=${x === v ? 'on' : ''} @click=${() => { U.stArea = x; rerender(); }}>${n}</button>`)}</div>` : nothing}
    ${rows.length ? html`<table class="t"><thead><tr><th>Zahl</th><th class="r">Ø Darts je Treffer</th><th class="r">Trefferquote</th><th class="r">Treffer / Darts</th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td>${numLabel(r.n)}</td><td class="r"><b>${r.hits ? fmt(r.darts / r.hits, 1) : '–'}</b></td><td class="r">${fmt((r.hits / r.darts) * 100, 0)} %</td><td class="r">${r.hits} / ${r.darts}</td></tr>`)}</tbody></table>
      <p class="mut small">${AREA.find(([x]) => x === v)![1]}, aus ${games} ${games === 1 ? 'Spiel' : 'Spielen'} im Zeitraum. Gezählt werden nur Spiele, bei denen jeder Dart einzeln eingetragen oder vom Board erkannt wurde.</p>`
      : html`<p class="mut small">Noch keine Spiele im Zeitraum, bei denen jeder Dart einzeln eingetragen oder vom Board erkannt wurde.</p>`}</section>`;
}
/** Around the World: Punkte je Zahl (es sind immer drei Darts) */
function atwTable(l: Rec[]) {
  const rows = atwNumbers(l);
  if (!rows.length) return nothing;
  return html`<section class="card" style="margin-top:14px"><h3 class="h3">Punkte je Zahl</h3>
    <table class="t"><thead><tr><th>Zahl</th><th class="r">Ø Punkte</th><th class="r">Beste Runde</th><th class="r">Runden</th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td>${numLabel(r.n)}</td><td class="r"><b>${fmt(r.pts / r.played, 1)}</b></td><td class="r">${r.best}</td><td class="r">${r.played}</td></tr>`)}</tbody></table>
    <p class="mut small">Je Runde drei Darts, höchstens 9 Punkte, beim Bull 6.</p></section>`;
}

/** Eigene Spieler: Auswahl, Vergleich auf einen Blick und Schalter für die normale Statistik */
function ownPanel(t: GameType, from: string) {
  const q = st(), m = me()!, ps = [m, ...ownPlayers()];
  const rows = ps.map(p => { const l = recs(p.id, t, from, 'own'); return { p, n: l.length, k: kpis(t, l, fmt), w: l.filter(r => S.games.find(g => g.id === r.gameId)?.pl[p.id]?.won).length }; });
  const heads = (rows.find(r => r.n)?.k ?? []).slice(0, 1).map(k => k.label.replace(/ \(.*\)$/, ''));
  return html`<section class="card own" style="margin-bottom:14px"><p class="mut small">Nur du siehst diese Spieler und ihre Werte. Spiele mit ihnen stehen hier${m.countPrivate ? ', deine eigenen Werte zählen zusätzlich in der normalen Statistik' : ' und zählen nicht in der normalen Statistik'}.</p>
    <div class="lgwrap"><table class="t"><thead><tr><th>Spieler</th><th class="r">Spiele</th><th class="r">Siege</th>${heads.map(h => html`<th class="r">${h}</th>`)}<th></th></tr></thead>
      <tbody>${rows.map(r => html`<tr class=${r.p.id === q.op ? 'q' : ''}><td><button class="lnk" @click=${() => { q.op = r.p.id; rerender(); }}>${r.p.id === m.id ? `${r.p.name} (ich)` : r.p.name}</button></td>
        <td class="r">${r.n}</td><td class="r">${r.w}</td>${heads.map((_, i) => html`<td class="r">${r.n ? r.k[i]?.value ?? '–' : '–'}</td>`)}
        <td class="r">${r.p.id === m.id ? nothing : html`<button class="lnk" @click=${() => editOwn(r.p)}>Bearbeiten</button>`}</td></tr>`)}</tbody></table></div>
    <div class="rs" style="margin-top:12px"><button @click=${async () => { const id = await addOwn(); if (id) q.op = id; rerender(); }}>+ Eigener Spieler</button>${countPrivateToggle()}</div>
    <p class="mut small">Der Schalter gilt für alle deine bisherigen und künftigen Spiele mit eigenen Spielern. Deine Mitspieler bleiben auch dann unsichtbar.</p></section>`;
}

export function statistikView() {
  if (U.rep) return reportPage('Zurück zur Statistik');
  if (U.ext) { const page = extGamePage(U.ext, leave, U.extMark); if (page) return page; U.ext = null; }
  if (U.best && player(U.best)) return bestPage(U.best);
  const q = st(), act = active();
  if (!q.p || !act.some(p => p.id === q.p)) q.p = (S.who?.player && act.some(p => p.id === S.who!.player)) ? S.who.player : act[0]?.id ?? null;
  if (q.own && !me()) q.own = false;
  const own = q.own as boolean, op = ownPlayers();
  if (own && q.op !== me()!.id && !op.some(p => p.id === q.op)) q.op = op.find(p => S.games.some(g => g.pl[p.id]))?.id ?? me()!.id;
  const pid = cur();
  if (!pid) return html`<p class="card">Noch keine Spieler.</p>`;
  const pp = player(pid)!, t = q.t as GameType, from = q.per ? addDays(today(), -q.per) : '0000', M = METRIC[t];
  const mode = html`<div class="seg">${([['one', 'Einzelner Spieler'], ['club', 'Ganzer Verein'], ...(me() ? [['own', 'Eigene Spieler']] : [])] as [string, string][]).map(([k, l]) =>
    html`<button class=${(own ? 'own' : vs().on ? 'club' : 'one') === k ? 'on' : ''} @click=${() => { vs().on = k === 'club'; q.own = k === 'own'; rerender(); }}>${l}</button>`)}</div>`;
  if (vs().on) {
    const seg2 = <V,>(cur: V, vals: [V, string][], set: (v: V) => void) => html`<div class="seg">${vals.map(([v, lab]) => html`<button class=${cur === v ? 'on' : ''} @click=${() => { set(v); rerender(); }}>${lab}</button>`)}</div>`;
    return html`<div class="head"><h2>Vereinsstatistik</h2>${mode}<button class="pri" title="Bestes Leg und bestes Spiel aller Spieler" @click=${() => { U.best = q.p; U.bestOvOn = true; U.bestFromOv = false; rerender(); scrollTo(0, 0); }}>Bestenliste Leg / Spiel</button></div>
      <div class="ctl">${seg2<GameType>(t, Object.entries(GN) as [GameType, string][], x => { q.t = x; vs().sort = 0; })}${seg2<number>(q.per, [[30, '30 Tage'], [90, '90 Tage'], [365, '1 Jahr'], [0, 'Alles']], x => { q.per = x; })}</div>
      ${vereinView(t, from)}`;
  }
  const l = recs(pid, t, from, own ? 'own' : undefined), rg = regression(l);
  let trend = 'Noch zu wenige Einheiten für einen Trend';
  if (rg && l.length) {
    const span = (+parseYmd(l[l.length - 1].date) - +parseYmd(l[0].date)) / 864e5, dv = rg.b * span;
    trend = `${pp.name}: ${dv >= 0 ? '+' : '−'}${fmt(Math.abs(dv), M.dec)} ${M.unit} ${q.per ? 'in ' + q.per + ' Tagen' : 'seit dem Start'}`;
  }
  const seg = <V,>(cur: V, vals: [V, string][], set: (v: V) => void) => html`<div class="seg">${vals.map(([v, lab]) => html`<button class=${cur === v ? 'on' : ''} @click=${() => { set(v); rerender(); }}>${lab}</button>`)}</div>`;
  const liga = withLiga();
  let rank = html``;
  if (t === 'x01' && !own) {
    // gleicher Zeitraum wie oben eingestellt; Vergleich mit dem gleich langen Zeitraum davor (bei "Alles" kein Vergleich)
    const per = q.per, prevFrom = per ? addDays(today(), -2 * per) : null;
    const rows = act.filter(p => p.kind !== 'gast').map(p => {
      const c = recs(p.id, 'x01', from, undefined, true), pr = prevFrom ? recs(p.id, 'x01', prevFrom, undefined, true).filter(x => x.date < from) : [];
      return { p, a: avg3(c), d: avg3(c) - avg3(pr), n: c.length };
    }).filter(r => r.n).sort((a, b) => b.a - a.a);
    const span = per ? `letzte ${per} Tage` : 'gesamter Zeitraum';
    rank = html`<section class="card" style="margin-top:14px"><h3 class="h3">Vereinsrangliste X01, ${span}${liga ? ' (inkl. Liga)' : ''}</h3>
      <table class="t stack"><thead><tr><th>Spieler</th><th class="r">3-Dart-Ø</th>${per ? html`<th class="r">Veränderung zu den ${per} Tagen davor</th>` : nothing}<th class="r">Einheiten</th></tr></thead>
      <tbody>${rows.map(r => html`<tr class=${r.p.id === q.p ? 'q' : ''}><td data-l="Spieler">${r.p.name}</td><td class="r" data-l="3-Dart-Ø">${fmt(r.a)}</td>
        ${per ? html`<td class="r ${r.d >= 0 ? 'up' : 'down'}" data-l="Veränderung">${Number.isFinite(r.d) ? (Math.abs(r.d) < 0.05 ? '±' : r.d > 0 ? '+' : '−') + fmt(Math.abs(r.d)) : '–'}</td>` : nothing}<td class="r" data-l="Einheiten">${r.n}</td></tr>`)}</tbody></table>
      ${act.some(p => p.hideTraining || p.hideAd) ? html`<p class="mut small">Ausgeblendete Trainings- und Autodarts-Spiele zählen hier nicht mit.</p>` : nothing}</section>`;
  }
  const groups: [string, string][] = [['liga', 'Ligaspieler'], ['mitglied', 'Vereinsmitglieder'], ['gast', 'Gäste heute']];
  const cmp = () => {
    const tr = recs(q.p!, 'x01', from, 'train').filter(r => r.source !== 'auto'), ad = recs(q.p!, 'x01', from, 'auto'), lg = recs(q.p!, 'x01', from, 'liga');
    const av = (x: Rec[]) => (x.length ? fmt(avg3(x)) : '–');
    return html`<p class="cmp"><span>Training <b>${av(tr)}</b></span>${ad.length ? html`<span>Autodarts <b>${av(ad)}</b></span>` : nothing}<span>Liga <b>${av(lg)}</b></span><span class="mut">3-Dart-Ø im Zeitraum, Liga aus 3K (${lg.length} ${lg.length === 1 ? "Spiel" : "Spiele"})</span></p>`;
  };
  const delBtn = (x: Rec) => own || (isAdmin() && !S.games.find(g => g.id === x.gameId)?.priv);
  return html`<div class="head"><h2>${own ? 'Eigene Spieler' : 'Statistik'}</h2>${mode}
      ${own ? nothing : html`<select aria-label="Spieler" @change=${(e: Event) => { q.p = (e.target as HTMLSelectElement).value; rerender(); }}>
        ${groups.map(([k, lab]) => { const ps = act.filter(p => p.kind === k); return ps.length ? html`<optgroup label=${lab}>${ps.map(p => html`<option value=${p.id} ?selected=${p.id === q.p}>${p.name}</option>`)}</optgroup>` : nothing; })}
      </select>`}
      ${pp.kind !== 'gast' && !own ? html`<button class="pri" title="Stärkstes Einzel und Doppel in der Liga" @click=${() => { U.best = q.p; U.bestOvOn = false; U.bestFromOv = false; rerender(); scrollTo(0, 0); }}>Bestes Einzel / Doppel</button>` : nothing}</div>
    ${own ? ownPanel(t, from) : nothing}
    ${thrownCard(pid, own)}
    <div class="ctl">${seg<GameType>(t, Object.entries(GN) as [GameType, string][], v => { q.t = v; })}${seg<number>(q.per, [[30, '30 Tage'], [90, '90 Tage'], [0, 'Alles']], v => { q.per = v; })}
      ${t === 'x01' && !own ? html`<button class="tog ${liga ? 'on' : ''}" role="switch" aria-checked=${liga} @click=${() => { try { localStorage.setItem(LIGA_KEY, liga ? '0' : '1'); } catch { /* egal */ } rerender(); }}><i></i>Ligaspiele einbeziehen</button>` : nothing}
      ${t === 'x01' && !own && S.ad?.length ? html`<button class="tog ${withAd() ? 'on' : ''}" role="switch" aria-checked=${withAd()} @click=${() => { toggleAd(); rerender(); }}><i></i>Autodarts einbeziehen</button>` : nothing}</div>
    ${t === 'x01' && !own && pp.kind === 'liga' ? cmp() : nothing}
    ${pp.kind === 'gast' && !own ? html`<p class="mut small">Gast: Diese Statistik wird morgen gelöscht.</p>` : nothing}
    ${own ? nothing : hiddenNote(pp, t)}
    <h3 class="trend">${trend}</h3>
    <p class="mut small">Grüne Punkte sind ${own ? 'Spiele mit eigenen Spielern' : 'Training und Turniere'}${t === 'x01' && l.some(r => r.source === 'auto') ? ', blaue Rauten Spiele aus Autodarts' : ''}${t === 'x01' && liga && !own ? ', gelbe Quadrate Ligaspiele aus 3K' : ''}. Die rote Linie zeigt den Trend.${own ? '' : ' Zählt zu Hause und im Vereinsheim gleichermaßen.'}</p>
    <div class="kpis">${l.length ? kpis(t, l, fmt).map(kpiCard) : html`<p class="mut">Keine Einheiten im Zeitraum.</p>`}</div>
    <div class="card"><div class="fig"><svg id="ch" role="img" aria-label=${'Verlauf ' + M.unit}></svg></div></div>
    ${progressCard(t, progRecs(pid, t, own))}
    ${heatCard(pid, g => g.date >= from && (own ? !!g.priv : inNormalStats(pid, g)), t)}
    ${highTable(t, l)}
    ${t === 'c80' ? c80Table(l) : t === 'atc' ? atcTable(l) : t === 'atw' ? atwTable(l) : nothing}
    <section class="card" style="margin-top:14px"><h3 class="h3">Letzte Einheiten</h3>
      ${l.length ? html`<p class="mut small">Spiel antippen für die ausführliche Statistik.</p>` : nothing}
      <table class="t"><thead><tr><th>Datum</th><th>Art</th><th class="r">${M.unit}</th>${isAdmin() || own ? html`<th></th>` : nothing}</tr></thead>
      <tbody>${l.slice(-(U.stAll ? 500 : 8)).reverse().map(x => html`<tr class="open" @click=${() => openRec(x)}><td><button class="lnk" title="Spielstatistik anzeigen">${WD[parseYmd(x.date).getDay()]}, ${dShort(x.date)} ›</button></td><td>${{ train: 'Training', tour: 'Turnier', liga: 'Liga', auto: 'Autodarts' }[x.source]}${x.label ? html`<span class="mut small"> · ${x.label}</span>` : ''}</td><td class="r">${fmt(x.y, M.dec)}</td>
        ${isAdmin() || own ? html`<td class="r">${x.gameId && delBtn(x) ? html`<button class="lnk dang" title="Spiel löschen" @click=${(e: Event) => { e.stopPropagation(); void delGame(x.gameId!, x.date); }}>Löschen</button>` : nothing}</td>` : nothing}</tr>`)}</tbody></table>
      ${l.length > 8 ? html`<button class="lnk" @click=${() => { U.stAll = !U.stAll; rerender(); }}>${U.stAll ? 'Nur die letzten 8 zeigen' : `Alle ${l.length} Einheiten zeigen`}</button>` : nothing}
      ${isAdmin() && !own ? html`<p class="mut small">Als Admin kannst du App-Spiele löschen, z. B. Testspiele. Ligaspiele aus 3K lassen sich hier nicht löschen.</p>` : nothing}</section>
    ${rank}`;
}
