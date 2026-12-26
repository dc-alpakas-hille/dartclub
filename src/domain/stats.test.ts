import { describe, expect, it } from 'vitest';
import { bands, sumBands } from '../../supabase/functions/_shared/bands';
import { dartsByPeriod, dartsIn, gamesIn, highPerGame, kpis, markedLeg, type Rec } from './stats';

const fmt = (n: number, d = 1) => n.toFixed(d);
const best = (type: 'hs' | 'cri', l: Rec[]) => kpis(type, l, fmt).find(k => k.label === 'Beste Partie')!;
const hs = (gameId: string, date: string, rounds: number, pts: number): Rec =>
  ({ gameId, date, type: 'hs', source: 'train', y: pts / rounds, s: { pts, darts: rounds * 3, rounds, hi: 100, n100: 0, n140: 0, n180: 0 } });
const cri = (gameId: string, date: string, y: number): Rec => ({ gameId, date, type: 'cri', source: 'train', y, s: { marks: y * 10, rounds: 10, pts: 0 } });

describe('Beste Partie führt zum Spiel', () => {
  it('Highscore: je Rundenzahl das Spiel mit den meisten Punkten', () => {
    const k = best('hs', [hs('a', '2026-12-01', 10, 600), hs('b', '2026-12-02', 10, 550), hs('c', '2026-12-03', 20, 1200)]);
    expect(k.value).toBe('600 (10 R.) · 1200 (20 R.)');
    expect(k.open!.map(o => o.rec.gameId)).toEqual(['a', 'c']);
  });
  it('Cricket: höchste Marks pro Runde, bei Gleichstand das neueste Spiel', () => {
    const k = best('cri', [cri('a', '2026-12-01', 2.5), cri('b', '2026-12-02', 2.5), cri('c', '2026-12-03', 1)]);
    expect(k.value).toBe('2.50');
    expect(k.open!.map(o => o.rec.gameId)).toEqual(['b']);
  });
  it('andere Rundenzahl: kein Link', () => { expect(best('hs', [hs('a', '2026-12-01', 5, 300)]).value).toBe('–'); });
});

describe('X01: Bestes Leg und Höchstes Finish führen zum Spiel', () => {
  const x = (gameId: string, date: string, best: number, hi: number): Rec => ({ gameId, date, type: 'x01', source: 'train', y: 50,
    s: { pts: 501, darts: 30, f9p: 150, f9d: 9, n100: 0, n140: 0, n180: 0, coH: 1, coD: 1, hi, best, legsW: 1, legsP: 1 } });
  const open = (l: Rec[], label: string) => kpis('x01', l, fmt).find(k => k.label === label)!;
  it('findet Spiel und Leg', () => {
    const l = [x('a', '2026-12-01', 18, 40), x('b', '2026-12-02', 0, 0), x('c', '2026-12-03', 21, 121)];
    expect(open(l, 'Bestes Leg')).toMatchObject({ value: '18 Darts', open: [{ rec: { gameId: 'a' }, leg: { by: 'best', v: 18 } }] });
    expect(open(l, 'Höchstes Finish')).toMatchObject({ value: '121', open: [{ rec: { gameId: 'c' }, leg: { by: 'hi', v: 121 } }] });
  });
  it('ohne gewonnenes Leg: Strich und kein Link', () => {
    for (const n of ['Bestes Leg', 'Höchstes Finish']) expect(open([x('b', '2026-12-02', 0, 0)], n)).toMatchObject({ value: '–', open: [] });
  });
  it('markiert nur gewonnene Legs', () => {
    const legs = [{ d: 18, w: false, co: null }, { d: 18, w: true, co: 40 }, { d: 24, w: true, co: 121 }];
    expect(markedLeg(legs, { by: 'best', v: 18 })).toBe(1);
    expect(markedLeg(legs, { by: 'hi', v: 121 })).toBe(2);
    expect(markedLeg(undefined, { by: 'best', v: 18 })).toBeNull();
    expect(markedLeg(legs, null)).toBeNull();
  });
});
describe('Highscore: Höchste Aufnahme führt zum Spiel', () => {
  it('nimmt das Spiel mit der höchsten Aufnahme', () => {
    const a = hs('a', '2026-12-01', 10, 600), b = hs('b', '2026-12-02', 10, 500);
    (a.s as any).hi = 180;
    expect(kpis('hs', [a, b], fmt).find(k => k.label === 'Höchste Aufnahme')).toMatchObject({ value: '180', open: [{ rec: { gameId: 'a' } }] });
  });
});
describe('Hohe Aufnahmen pro Spiel', () => {
  const x = (n: [number, number, number, number?, number?], games?: number): Rec => ({ date: '2026-12-01', type: 'x01', source: games ? 'liga' : 'train', y: 50, games,
    s: { pts: 501, darts: 30, f9p: 150, f9d: 9, n180: n[0], n140: n[1], n100: n[2], n80: n[3], n60: n[4], coH: 1, coD: 1, hi: 0, best: 0, legsW: 1, legsP: 1 } });
  it('Schnitt über alle Spiele, auch über die ohne hohe Aufnahme', () => {
    expect(highPerGame('x01', [x([1, 1, 3, 2, 4]), x([0, 1, 1, 0, 2]), x([0, 0, 0, 0, 0]), x([0, 0, 2, 1, 0])]).map(r => [r.label, r.total, r.avg]))
      .toEqual([['180', 1, 0.25], ['140+', 2, 0.5], ['100+', 6, 1.5], ['80+', 3, 0.75], ['60+', 6, 1.5]]);
  });
  it('Liga: ein Spieltag mit zwei Einzeln zählt als zwei Spiele', () => {
    const l = [x([0, 2, 4, 6, 8], 2), x([0, 1, 2, 0, 1])];
    expect(gamesIn(l)).toBe(3);
    expect(highPerGame('x01', l).map(r => r.avg)).toEqual([0, 1, 2, 2, 3]);
  });
  it('Spiele ohne einzelne Aufnahmen zählen bei 80+ und 60+ nicht mit', () => {
    expect(highPerGame('x01', [x([0, 0, 2, 3, 5]), x([0, 0, 4])]).map(r => [r.games, r.avg])).toEqual([[2, 0], [2, 0], [2, 3], [1, 3], [1, 5]]);
    expect(highPerGame('x01', [x([0, 0, 4])])[3]).toMatchObject({ games: 0, avg: NaN });
  });
  it('andere Spielarten und leere Liste: nichts', () => {
    expect(highPerGame('cri', [cri('a', '2026-12-01', 2)])).toEqual([]);
    expect(highPerGame('x01', [])).toEqual([]);
  });
});
describe('60+ und 80+ aus den Aufnahmen von 3K und Autodarts', () => {
  it('Grenzen, überworfene zählen nicht, ohne Aufnahmen leer', () => {
    expect(bands([[{ p: 59 }, { p: 60 }, { p: 79 }], [{ p: 80 }, { p: 99 }, { p: 100 }, { p: 85, b: 1 }]])).toEqual({ n60: 2, n80: 2 });
    expect(bands([[], []])).toEqual({});
  });
  it('Spieltag: Summe nur, wenn alle Spiele Aufnahmen haben', () => {
    expect(sumBands([{ n60: 1, n80: 2 }, { n60: 3, n80: 0 }])).toEqual({ n60: 4, n80: 2 });
    expect(sumBands([{ n60: 1, n80: 2 }, {}])).toEqual({});
  });
});

describe('Geworfene Darts', () => {
  const t = (date: string, darts: number) => ({ date, darts, source: 'train' as const });
  it('zählt nach dem Kalender, die Woche beginnt am Montag', () => {
    // 26.12.2026 ist ein Samstag, die Woche beginnt am 21.12.
    const l = [t('2026-12-26', 30), t('2026-12-21', 20), t('2026-12-20', 9), t('2026-12-01', 6), t('2026-11-30', 3), t('2026-01-01', 2), t('2025-12-31', 1)];
    expect(dartsByPeriod(l, '2026-12-26')).toEqual({ day: 30, week: 50, month: 65, year: 70, all: 71 });
  });
  it('Sonntag gehört zur laufenden Woche, Montag beginnt eine neue', () => {
    const l = [t('2026-12-21', 5), t('2026-12-27', 7)];
    expect(dartsByPeriod(l, '2026-12-27').week).toBe(12);
    expect(dartsByPeriod(l, '2026-12-28')).toMatchObject({ day: 0, week: 0, month: 12 });
  });
  it('Woche über den Jahreswechsel', () => {
    expect(dartsByPeriod([t('2026-12-31', 9), t('2027-01-01', 3)], '2027-01-01')).toEqual({ day: 3, week: 12, month: 3, year: 3, all: 12 });
  });
  it('Cricket: drei Darts je Runde, sonst die gespeicherte Zahl', () => {
    expect(dartsIn('cri', { marks: 12, rounds: 8, pts: 40 })).toBe(24);
    expect(dartsIn('bob', { score: 0, hits: 1, darts: 27, out: 1 })).toBe(27);
  });
});
