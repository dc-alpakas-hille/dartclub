/** Fortschritt: Kennzahlen je Woche oder Monat und ein Vergleich früher/zuletzt, der Zufallsschwankungen berücksichtigt. */
import type { GameType } from './types';
import { dartsIn, type Rec } from './stats';
import { addDays, parseYmd } from '../lib/util';

/** Kennzahl als Quotient, damit lange Spiele mehr zählen als kurze: Wert = Summe num / Summe den */
export interface PMetric { k: string; label: string; unit: string; dec: number; num: (s: any) => number; den: (s: any) => number; /** kleiner ist besser */ low?: boolean; /** 3K liefert den Wert nicht */ noLiga?: boolean }
const avg: PMetric = { k: 'avg', label: '3-Dart-Ø', unit: '', dec: 1, num: s => s.pts * 3, den: s => s.darts };
const ton: PMetric = { k: 'ton', label: 'Aufnahmen ab 100', unit: ' %', dec: 1, num: s => (s.n100 + s.n140 + s.n180) * 300, den: s => s.darts };
const perRound = (label: string, k: string): PMetric => ({ k, label, unit: '', dec: 2, num: s => s[k], den: s => s.rounds });
const checks: PMetric = { k: 'chk', label: 'Checkquote', unit: ' %', dec: 0, num: s => s.checks * 100, den: s => s.att };
const dbl: PMetric = { k: 'dbl', label: 'Doppelquote', unit: ' %', dec: 0, num: s => s.checks * 100, den: s => s.coD };
export const PROGRESS: Record<GameType, PMetric[]> = {
  x01: [avg, { k: 'f9', label: 'First 9 Ø', unit: '', dec: 1, num: s => s.f9p * 3, den: s => s.f9d }, ton,
    { k: 'co', label: 'Checkout-Quote', unit: ' %', dec: 0, num: s => s.coH * 100, den: s => s.coD, noLiga: true }],
  hs: [avg, ton],
  cri: [perRound('Marks pro Runde', 'marks')],
  atc: [{ k: 'hit', label: 'Trefferquote', unit: ' %', dec: 0, num: s => s.hits * 100, den: s => s.darts }],
  atw: [perRound('Punkte pro Runde', 'pts')],
  wu: [perRound('Punkte pro Runde', 'pts')],
  bob: [{ k: 'pts', label: 'Punkte', unit: '', dec: 0, num: s => s.score, den: () => 1 },
    { k: 'hit', label: 'Doppelquote', unit: ' %', dec: 0, num: s => s.hits * 100, den: s => s.darts }],
  c121: [checks, dbl],
  c170: [checks, dbl],
  c80: [{ k: 'vis', label: 'Versuche pro Zahl', unit: '', dec: 2, num: s => s.visits, den: s => s.n, low: true }],
};

export type Step = 'week' | 'month';
export interface Bucket { from: string; value: number; games: number; darts: number }
const startOf = (d: string, by: Step) => (by === 'month' ? d.slice(0, 8) + '01' : addDays(d, -((parseYmd(d).getDay() + 6) % 7)));
/** Werte je Woche (ab Montag) oder Monat; Zeiträume ohne Wert fehlen */
export function buckets(l: Rec[], m: PMetric, by: Step): Bucket[] {
  const g = new Map<string, { n: number; d: number; games: number; darts: number }>();
  for (const r of l) {
    const k = startOf(r.date, by), x = g.get(k) ?? { n: 0, d: 0, games: 0, darts: 0 };
    x.n += m.num(r.s) || 0; x.d += m.den(r.s) || 0; x.games += r.games ?? 1; x.darts += dartsIn(r.type, r.s);
    g.set(k, x);
  }
  return [...g].filter(([, x]) => x.d > 0).sort(([a], [b]) => a.localeCompare(b)).map(([from, x]) => ({ from, value: x.n / x.d, games: x.games, darts: x.darts }));
}

/** So viele Tage mit Spielen braucht jede Hälfte für ein Urteil */
export const MIN_DAYS = 4;
export interface Half { from: string; to: string; value: number; days: number }
export type Progress =
  | { state: 'few'; /** Tage mit Spielen, die noch fehlen */ missing: number; /** welcher Seite des Vergleichs sie fehlen (nur beim Saisonvergleich) */ side?: 'before' | 'now' }
  | { state: 'better' | 'worse' | 'same'; before: Half; now: Half; diff: number; /** erst ab diesem Unterschied gilt er als gesichert (95 %) */ need: number };

type Day = [string, { n: number; d: number }];
/** Gerechnet wird mit ganzen Tagen statt einzelnen Spielen, weil Spiele desselben Abends einander ähneln und sonst mehr Sicherheit vortäuschen. */
function daysOf(l: Rec[], m: PMetric): Day[] {
  const g = new Map<string, { n: number; d: number }>();
  for (const r of l) { const x = g.get(r.date) ?? { n: 0, d: 0 }; x.n += m.num(r.s) || 0; x.d += m.den(r.s) || 0; g.set(r.date, x); }
  return [...g].filter(([, x]) => x.d > 0).sort(([a], [b]) => a.localeCompare(b));
}
function compare(before: Day[], now: Day[], m: PMetric): Progress {
  const half = (p: Day[]) => {
    const n = p.length, d = p.reduce((a, [, x]) => a + x.d, 0), value = p.reduce((a, [, x]) => a + x.n, 0) / d;
    const err = p.reduce((a, [, x]) => a + (x.n - value * x.d) ** 2, 0) * n / (n - 1) / d ** 2;
    return { h: { from: p[0][0], to: p[n - 1][0], value, days: n } as Half, err };
  };
  const a = half(before), b = half(now), diff = b.h.value - a.h.value;
  // Näherung der t-Verteilung (95 %), vorsichtig mit den Freiheitsgraden der kleineren Hälfte
  const df = Math.min(before.length, now.length) - 1, need = (1.96 + 2.4 / df + 3.8 / df ** 2) * Math.sqrt(a.err + b.err);
  const state = Math.abs(diff) <= need || !diff ? 'same' : diff > 0 === !m.low ? 'better' : 'worse';
  return { state, before: a.h, now: b.h, diff, need };
}

/** Vergleicht die zweite Hälfte der Spieltage mit der ersten */
export function progress(l: Rec[], m: PMetric): Progress {
  const days = daysOf(l, m), cut = Math.ceil(days.length / 2);
  return days.length < 2 * MIN_DAYS ? { state: 'few', missing: 2 * MIN_DAYS - days.length } : compare(days.slice(0, cut), days.slice(cut), m);
}

export interface SeasonEnd { team_id: string | null; archived_at?: string }
/** Runden derselben Saison (z. B. Vorrunde und Meisterrunde) enden mit weniger Abstand als ganze Saisons */
const SAME_SEASON_MS = 270 * 864e5;
/** Saison eines Ligaeintrags: 0 = laufende, 1 = die davor usw. Grenzen sind die Abschlüsse der Saisons der Mannschaft. */
export function seasonIndex(r: Pick<Rec, 'date' | 'teamId'>, ends: SeasonEnd[]): number {
  const own = ends.filter(e => e.archived_at && e.team_id === r.teamId).map(e => e.archived_at!).sort().reverse();
  let i = 0, last = Infinity;   // last: jüngster Abschluss der gerade betrachteten Saison
  for (const e of own) {
    if (r.date > e.slice(0, 10)) break;
    if (last - Date.parse(e) >= SAME_SEASON_MS) { i++; last = Date.parse(e); }
  }
  return i;
}
/** Vergleicht die jüngste Saison mit Werten mit der davor; null, wenn es keine davor gibt. current: die jüngste ist die laufende */
export function seasonProgress(l: Rec[], m: PMetric, ends: SeasonEnd[]): { r: Progress; current: boolean } | null {
  const by = new Map<number, Rec[]>();
  for (const r of l) if (m.den(r.s) > 0) { const i = seasonIndex(r, ends); by.set(i, [...(by.get(i) ?? []), r]); }
  const i = Math.min(...by.keys()), prev = by.get(i + 1);
  if (!prev) return null;
  const now = daysOf(by.get(i)!, m), before = daysOf(prev, m);
  const r: Progress = now.length < MIN_DAYS ? { state: 'few', missing: MIN_DAYS - now.length, side: 'now' }
    : before.length < MIN_DAYS ? { state: 'few', missing: MIN_DAYS - before.length, side: 'before' } : compare(before, now, m);
  return { r, current: i === 0 };
}
