/** Statistik aus gespeicherten Spielzusammenfassungen. */
import type { AtcSummary, AtwSummary, BobSummary, C80Summary, CoSummary, CriSummary, GameType, HsSummary, Summary, WuSummary, X01Summary } from './types';
import { addDays, parseYmd } from '../lib/util';

/** Herkunft: Training und Turniere in der App, Liga aus 3K, Autodarts (vom Spieler verbunden) */
export type Source = 'train' | 'tour' | 'liga' | 'auto';
export interface Rec { date: string; type: GameType; source: Source; s: Summary; y: number; label?: string; gameId?: string; /** Eintrag aus Autodarts oder Liga (3K) */ extId?: string; /** Mannschaft bei Ligaeinträgen */ teamId?: string | null; /** Zahl der Spiele im Eintrag: Liga fasst die Einzel eines Spieltags zusammen (sonst 1) */ games?: number }

export const METRIC: Record<GameType, { unit: string; dec: number; v: (s: any) => number }> = {
  x01: { unit: '3-Dart-Ø', dec: 1, v: (s: X01Summary) => (s.darts ? (s.pts / s.darts) * 3 : NaN) },
  cri: { unit: 'Marks pro Runde', dec: 2, v: (s: CriSummary) => (s.rounds ? s.marks / s.rounds : NaN) },
  atc: { unit: 'Trefferquote in %', dec: 0, v: (s: AtcSummary) => (s.darts ? (s.hits / s.darts) * 100 : NaN) },
  atw: { unit: 'Punkte pro Runde', dec: 2, v: (s: AtwSummary) => (s.rounds ? s.pts / s.rounds : NaN) },
  wu: { unit: 'Punkte pro Runde', dec: 2, v: (s: WuSummary) => (s.rounds ? s.pts / s.rounds : NaN) },
  bob: { unit: "Punkte bei Bob's 27", dec: 0, v: (s: BobSummary) => s.score },
  c121: { unit: 'Höchster Check bei 121', dec: 0, v: (s: CoSummary) => s.best || NaN },
  c170: { unit: 'Checkquote 170 in %', dec: 0, v: (s: CoSummary) => (s.att ? (s.checks / s.att) * 100 : NaN) },
  c80: { unit: 'Versuche pro Zahl bei Check80', dec: 2, v: (s: C80Summary) => (s.n ? s.visits / s.n : NaN) },
  hs: { unit: '3-Dart-Ø', dec: 1, v: (s: HsSummary) => (s.darts ? (s.pts / s.darts) * 3 : NaN) },
};

export const sumOf = (l: Rec[], k: string) => l.reduce((a, x) => a + (((x.s as any)[k] as number) || 0), 0);
/**
 * Checkout-Quote nur aus Spielen in der App: 3K liefert keine verlässliche Zahl der Darts aufs Doppel
 * (checkDarts fehlt oft oder ist kleiner als die Zahl der Checks), Ligaspiele bleiben deshalb außen vor.
 */
export const coParts = (l: Rec[]) => { const a = l.filter(r => r.source !== 'liga'); return { hit: sumOf(a, 'coH'), darts: sumOf(a, 'coD') }; };
export const coRate = (l: Rec[]) => { const { hit, darts } = coParts(l); return darts ? (hit / darts) * 100 : NaN; };
export const avg3 = (l: Rec[]) => { const d = sumOf(l, 'darts'); return d ? (sumOf(l, 'pts') / d) * 3 : NaN; };

/** Lineare Regression über die Zeit (Tage) → Steigung pro Tag */
export function regression(l: Rec[]): { a: number; b: number } | null {
  const n = l.length;
  if (n < 3) return null;
  const xs = l.map(p => Date.parse(p.date) / 864e5), mx = xs.reduce((a, b) => a + b) / n, my = l.reduce((a, p) => a + p.y, 0) / n;
  let num = 0, den = 0;
  xs.forEach((x, i) => { num += (x - mx) * (l[i].y - my); den += (x - mx) ** 2; });
  const b = den ? num / den : 0;
  return { b, a: my - b * mx };
}

/** Leg, das beim Öffnen gezeigt wird: kürzestes gewonnenes (Darts) oder höchstes Finish (Punkte) */
export interface LegMark { by: 'best' | 'hi'; v: number }
/** Teil eines Werts, der zu einem bestimmten Spiel gehört (z. B. „Beste Partie“) */
export interface KpiOpen { text: string; rec: Rec; leg?: LegMark }
export interface Kpi { label: string; value: string; open?: KpiOpen[] }
/** Index des markierten Legs in einer Leg-Liste (d Darts, w gewonnen, co Checkout), sonst null */
export function markedLeg(legs: { d: number; w: boolean; co: number | null }[] | undefined, m: LegMark | null | undefined): number | null {
  const i = m && legs ? legs.findIndex(l => l.w && (m.by === 'best' ? l.d : l.co) === m.v) : -1;
  return i < 0 ? null : i;
}
/** Eintrag mit dem höchsten Wert, bei Gleichstand der neueste */
const top = (l: Rec[], v: (r: Rec) => number) => l.reduce((b, r) => (v(r) > v(b) || (v(r) === v(b) && r.date >= b.date) ? r : b));

export function kpis(type: GameType, l: Rec[], fmt: (n: number, d?: number) => string): Kpi[] {
  if (!l.length) return [];
  const k = (label: string, value: string): Kpi => ({ label, value });
  const game = (label: string, open: KpiOpen[]): Kpi => ({ label, value: open.map(o => o.text).join(' · ') || '–', open });
  if (type === 'x01') {
    const cq = coRate(l), X = (r: Rec) => r.s as X01Summary;
    const hi = top(l, r => X(r).hi || 0), best = top(l, r => -(X(r).best || Infinity)), h = X(hi).hi, b = X(best).best;
    return [
      k('3-Dart-Ø', fmt(avg3(l))),
      k('First 9 Ø', fmt((sumOf(l, 'f9p') / sumOf(l, 'f9d')) * 3)),
      k(Number.isFinite(cq) ? `Checkout-Quote (${coParts(l).hit}/${coParts(l).darts})` : 'Checkout-Quote', Number.isFinite(cq) ? fmt(cq, 0) + ' %' : '–'),
      k('100+ / 140+ / 180', `${sumOf(l, 'n100')} / ${sumOf(l, 'n140')} / ${sumOf(l, 'n180')}`),
      game('Höchstes Finish', h ? [{ text: String(h), rec: hi, leg: { by: 'hi', v: h } }] : []),
      game('Bestes Leg', b ? [{ text: `${b} Darts`, rec: best, leg: { by: 'best', v: b } }] : []),
    ];
  }
  if (type === 'cri') return [
    k('Marks pro Runde', fmt(sumOf(l, 'marks') / sumOf(l, 'rounds'), 2)),
    game('Beste Partie', [top(l, x => x.y)].map(rec => ({ text: fmt(rec.y, 2), rec }))),
    k('Partien', String(l.length)),
  ];
  if (type === 'c80') {
    const n = sumOf(l, 'n'), vis = sumOf(l, 'visits'), first = sumOf(l, 'first');
    return [
      k('Ø Versuche pro Zahl', n ? fmt(vis / n, 2) : '–'),
      k('Im ersten Versuch', n ? fmt((first / n) * 100, 0) + ' %' : '–'),
      k('Versuche gesamt', String(vis)),
      k('Zahlen gecheckt', String(n)),
      k('Partien', String(l.length)),
    ];
  }
  if (type === 'c121' || type === 'c170') {
    const att = sumOf(l, 'att'), ch = sumOf(l, 'checks'), cd = sumOf(l, 'cDarts'), dd = sumOf(l, 'coD');
    const best = Math.max(...l.map(x => (x.s as CoSummary).best || 0));
    return [
      k('Checkquote', att ? fmt((ch / att) * 100, 0) + ' %' : '–'),
      k('Checks / Versuche', `${ch} / ${att}`),
      k('Ø Darts pro Check', ch ? fmt(cd / ch, 1) : '–'),
      k('Doppelquote', dd ? fmt((ch / dd) * 100, 0) + ' %' : '–'),
      ...(type === 'c121' ? [k('Höchster Check', best ? String(best) : '–')] : []),
    ];
  }
  if (type === 'hs') {
    const pts = (x: Rec) => (x.s as HsSummary).pts;
    const best = [10, 20, 30, 50].map(r => [r, l.filter(x => (x.s as HsSummary).rounds === r)] as const).filter(([, v]) => v.length)
      .map(([r, v]) => { const rec = top(v, pts); return { text: `${pts(rec)} (${r} R.)`, rec }; });
    return [
      k('3-Dart-Ø', fmt(avg3(l))),
      game('Beste Partie', best),
      game('Höchste Aufnahme', [top(l, x => (x.s as HsSummary).hi || 0)].map(rec => ({ text: String((rec.s as HsSummary).hi || 0), rec }))),
      k('60+ / 80+', `${sumOf(l, 'n60')} / ${sumOf(l, 'n80')}`),
      k('100+ / 140+ / 180', `${sumOf(l, 'n100')} / ${sumOf(l, 'n140')} / ${sumOf(l, 'n180')}`),
      k('Partien', String(l.length)),
    ];
  }
  if (type === 'atw') {
    const A = (r: Rec) => r.s as AtwSummary, full = l.filter(r => A(r).rounds >= 21);
    return [
      k('Punkte pro Runde', fmt(sumOf(l, 'pts') / sumOf(l, 'rounds'), 2)),
      game('Beste Partie', full.length ? [top(full, r => A(r).pts)].map(rec => ({ text: `${A(rec).pts} Punkte`, rec })) : []),
      k('Partien', String(l.length)),
    ];
  }
  if (type === 'wu') {
    // Bestwerte nur bei gleicher Rundenzahl vergleichbar
    const pts = (r: Rec) => (r.s as WuSummary).pts;
    const best = [10, 20, 30].map(n => [n, l.filter(r => (r.s as WuSummary).rounds === n)] as const).filter(([, v]) => v.length)
      .map(([n, v]) => { const rec = top(v, pts); return { text: `${pts(rec)} (${n} R.)`, rec }; });
    return [
      k('Punkte pro Runde', fmt(sumOf(l, 'pts') / sumOf(l, 'rounds'), 2)),
      game('Beste Partie', best),
      k('25 / Bull', `${sumOf(l, 'n25')} / ${sumOf(l, 'nBull')}`),
      k('Triple / Doppel', `${sumOf(l, 'nT')} / ${sumOf(l, 'nD')}`),
      k('Partien', String(l.length)),
    ];
  }
  if (type === 'atc') {
    // Je nach Einstellung sind unterschiedlich viele Treffer nötig: Bestwerte nur innerhalb derselben Einstellung vergleichen
    const A = (r: Rec) => r.s as AtcSummary, fin = l.filter(r => A(r).fin);
    const best = [1, 2, 3, 4, 5].map(n => [n, fin.filter(r => (A(r).need ?? 1) === n)] as const).filter(([, v]) => v.length)
      .map(([n, v]) => { const rec = top(v, r => -A(r).darts); return { text: `${A(rec).darts} (${n}×)`, rec }; });
    return [
      k('Trefferquote', fmt((sumOf(l, 'hits') / sumOf(l, 'darts')) * 100, 0) + ' %'),
      game('Wenigste Darts (Treffer je Feld)', best),
      k('Durchgänge', String(l.length)),
    ];
  }
  return [
    k('Ø Punkte', fmt(l.reduce((a, x) => a + x.y, 0) / l.length, 0)),
    k('Bestwert', String(Math.max(...l.map(x => x.y)))),
    k('Doppelquote', fmt((sumOf(l, 'hits') / sumOf(l, 'darts')) * 100, 0) + ' %'),
  ];
}

/** Geworfene hohe Aufnahmen (X01, Highscore): gesamt und im Schnitt pro Spiel; die Stufen überschneiden sich nicht */
export interface HighRow { label: string; range: string; /** Spiele, bei denen diese Stufe erfasst ist */ games: number; total: number; avg: number }
export const gamesIn = (l: Rec[]) => l.reduce((a, r) => a + (r.games || 1), 0);
const HIGH = [['180', '', 'n180'], ['140+', '140–179', 'n140'], ['100+', '100–139', 'n100'], ['80+', '80–99', 'n80'], ['60+', '60–79', 'n60']] as const;
export function highPerGame(type: GameType, l: Rec[]): HighRow[] {
  if ((type !== 'x01' && type !== 'hs') || !l.length) return [];
  return HIGH.map(([label, range, k]) => {
    // Einträge ohne einzelne Aufnahmen kennen 80+ und 60+ nicht: weglassen statt als 0 zu zählen
    const known = l.filter(r => (r.s as X01Summary | HsSummary)[k] !== undefined), games = gamesIn(known), total = sumOf(known, k);
    return { label, range, games, total, avg: games ? total / games : NaN };
  });
}

/** Check80: Versuche je Zahl über alle Spiele (nur Spiele mit erfassten Versuchen je Zahl) */
export interface C80Num { n: number; played: number; checked: number; tries: number; first: number }
export function c80Numbers(l: Rec[]): C80Num[] {
  const m = new Map<number, C80Num>();
  for (const r of l) for (const [n, t, ok] of (r.s as C80Summary).per ?? []) {
    const x = m.get(n) ?? { n, played: 0, checked: 0, tries: 0, first: 0 };
    x.played++; x.tries += t;
    if (ok) { x.checked++; if (t === 1) x.first++; }
    m.set(n, x);
  }
  return [...m.values()].sort((a, b) => a.n - b.n);
}

/** Around the Clock: Darts und Treffer je Zahl über alle Spiele mit denselben Zielfeldern (nur Spiele, bei denen jeder Dart erfasst ist) */
export interface AtcNum { n: number; darts: number; hits: number }
export function atcNumbers(l: Rec[], v: string): { rows: AtcNum[]; games: number } {
  const m = new Map<number, AtcNum>(), use = l.map(r => r.s as AtcSummary).filter(s => s.v === v && s.per);
  for (const s of use) for (const [n, darts, hits] of s.per!) {
    const x = m.get(n) ?? { n, darts: 0, hits: 0 };
    x.darts += darts; x.hits += hits;
    m.set(n, x);
  }
  return { rows: [...m.values()].sort((a, b) => a.n - b.n), games: use.length };
}
/** Around the World: Punkte je Zahl über alle Spiele */
export interface AtwNum { n: number; played: number; pts: number; best: number }
export function atwNumbers(l: Rec[]): AtwNum[] {
  const m = new Map<number, AtwNum>();
  for (const r of l) for (const [n, p] of (r.s as AtwSummary).per ?? []) {
    const x = m.get(n) ?? { n, played: 0, pts: 0, best: 0 };
    x.played++; x.pts += p; x.best = Math.max(x.best, p);
    m.set(n, x);
  }
  return [...m.values()].sort((a, b) => a.n - b.n);
}

/** Geworfene Darts eines Spiels aus der Zusammenfassung; Cricket speichert nur Runden zu je drei Darts */
export const dartsIn = (type: GameType, s: Summary): number => (type === 'cri' ? ((s as CriSummary).rounds || 0) * 3 : (s as { darts?: number }).darts || 0);

/** Darts eines Spiels (oder Ligaspieltags) an einem Tag */
export interface Thrown { date: string; darts: number; source: Source }
export type PeriodKey = 'day' | 'week' | 'month' | 'year' | 'all';
/** Darts je Zeitraum nach dem Kalender (Woche ab Montag); now = heutiges Datum YYYY-MM-DD */
export function dartsByPeriod(l: Thrown[], now: string): Record<PeriodKey, number> {
  const from: Record<PeriodKey, string> = { day: now, week: addDays(now, -((parseYmd(now).getDay() + 6) % 7)), month: now.slice(0, 8) + '01', year: now.slice(0, 5) + '01-01', all: '' };
  return Object.fromEntries((Object.keys(from) as PeriodKey[]).map(k => [k, l.reduce((a, t) => a + (t.date >= from[k] ? t.darts : 0), 0)])) as Record<PeriodKey, number>;
}
