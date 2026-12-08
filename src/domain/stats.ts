/** Statistik aus gespeicherten Spielzusammenfassungen. */
import type { AtcSummary, BobSummary, CriSummary, GameType, HsSummary, Summary, X01Summary } from './types';

export type Source = 'train' | 'tour' | 'liga';
export interface Rec { date: string; type: GameType; source: Source; s: Summary; y: number; label?: string }

export const METRIC: Record<GameType, { unit: string; dec: number; v: (s: any) => number }> = {
  x01: { unit: '3-Dart-Ø', dec: 1, v: (s: X01Summary) => (s.darts ? (s.pts / s.darts) * 3 : NaN) },
  cri: { unit: 'Marks pro Runde', dec: 2, v: (s: CriSummary) => (s.rounds ? s.marks / s.rounds : NaN) },
  atc: { unit: 'Trefferquote in %', dec: 0, v: (s: AtcSummary) => (s.darts ? (s.hits / s.darts) * 100 : NaN) },
  bob: { unit: "Punkte bei Bob's 27", dec: 0, v: (s: BobSummary) => s.score },
  hs: { unit: '3-Dart-Ø', dec: 1, v: (s: HsSummary) => (s.darts ? (s.pts / s.darts) * 3 : NaN) },
};

export const sumOf = (l: Rec[], k: string) => l.reduce((a, x) => a + (((x.s as any)[k] as number) || 0), 0);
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

export interface Kpi { label: string; value: string }

export function kpis(type: GameType, l: Rec[], fmt: (n: number, d?: number) => string): Kpi[] {
  if (!l.length) return [];
  const k = (label: string, value: string): Kpi => ({ label, value });
  if (type === 'x01') {
    const cd = sumOf(l, 'coD'), best = Math.min(...l.map(x => (x.s as X01Summary).best || Infinity));
    return [
      k('3-Dart-Ø', fmt(avg3(l))),
      k('First 9 Ø', fmt((sumOf(l, 'f9p') / sumOf(l, 'f9d')) * 3)),
      k('Checkout-Quote', cd ? fmt((sumOf(l, 'coH') / cd) * 100, 0) + ' %' : '–'),
      k('100+ / 140+ / 180', `${sumOf(l, 'n100')} / ${sumOf(l, 'n140')} / ${sumOf(l, 'n180')}`),
      k('Höchstes Finish', String(Math.max(...l.map(x => (x.s as X01Summary).hi || 0)) || '–')),
      k('Bestes Leg', Number.isFinite(best) ? best + ' Darts' : '–'),
    ];
  }
  if (type === 'cri') return [
    k('Marks pro Runde', fmt(sumOf(l, 'marks') / sumOf(l, 'rounds'), 2)),
    k('Beste Partie', fmt(Math.max(...l.map(x => x.y)), 2)),
    k('Partien', String(l.length)),
  ];
  if (type === 'hs') {
    const by = (r: number) => l.filter(x => (x.s as HsSummary).rounds === r).map(x => (x.s as HsSummary).pts);
    const best = [10, 20, 30, 50].map(r => [r, by(r)] as const).filter(([, v]) => v.length).map(([r, v]) => `${Math.max(...v)} (${r} R.)`);
    return [
      k('3-Dart-Ø', fmt(avg3(l))),
      k('Beste Partie', best.length ? best.join(' · ') : '–'),
      k('Höchste Aufnahme', String(Math.max(...l.map(x => (x.s as HsSummary).hi || 0)))),
      k('100+ / 140+ / 180', `${sumOf(l, 'n100')} / ${sumOf(l, 'n140')} / ${sumOf(l, 'n180')}`),
      k('Partien', String(l.length)),
    ];
  }
  if (type === 'atc') {
    const fin = l.filter(x => (x.s as AtcSummary).fin).map(x => (x.s as AtcSummary).darts);
    return [
      k('Trefferquote', fmt((sumOf(l, 'hits') / sumOf(l, 'darts')) * 100, 0) + ' %'),
      k('Wenigste Darts', fin.length ? String(Math.min(...fin)) : '–'),
      k('Durchgänge', String(l.length)),
    ];
  }
  return [
    k('Ø Punkte', fmt(l.reduce((a, x) => a + x.y, 0) / l.length, 0)),
    k('Bestwert', String(Math.max(...l.map(x => x.y)))),
    k('Doppelquote', fmt((sumOf(l, 'hits') / sumOf(l, 'darts')) * 100, 0) + ' %'),
  ];
}
