import { describe, expect, it } from 'vitest';
import { PROGRESS, buckets, progress } from './progress';
import type { Rec } from './stats';
import { addDays } from '../lib/util';

const x = (date: string, pts: number, darts = 90): Rec => ({ date, type: 'x01', source: 'train', y: 0, s: { pts, darts, f9p: 0, f9d: 0, n100: 1, n140: 1, n180: 1, coH: 0, coD: 0, hi: 0, best: 0, legsW: 0, legsP: 0 } });
const avg = PROGRESS.x01[0];
const run = (v: number[]) => v.map((a, i) => x(addDays('2026-10-01', i * 3), a * 30));

describe('Fortschritt', () => {
  it('fasst nach Monat und Woche ab Montag zusammen, gewichtet nach Darts', () => {
    const l = [x('2026-11-29', 1500), x('2026-11-30', 600, 30), x('2026-12-01', 1800)];
    expect(buckets(l, avg, 'month').map(b => [b.from, b.value, b.games])).toEqual([['2026-11-01', 52.5, 2], ['2026-12-01', 60, 1]]);
    expect(buckets(l, avg, 'week').map(b => b.from)).toEqual(['2026-11-23', '2026-11-30']);
  });
  it('rechnet Aufnahmen ab 100 in Prozent', () => expect(buckets([x('2026-12-01', 1800)], PROGRESS.x01[2], 'month')[0].value).toBe(10));
  it('urteilt erst ab acht Tagen; mehrere Spiele am Tag zählen als einer', () => {
    expect(progress([...run([50, 51, 52]), ...run([50, 51, 52])], avg)).toEqual({ state: 'few', missing: 5 });
    expect(progress([], avg)).toEqual({ state: 'few', missing: 8 });
  });
  it('unterscheidet Fortschritt, Rückgang und Schwankung', () => {
    expect(progress(run([50, 51, 50, 51, 58, 59, 58, 59]), avg)).toMatchObject({ state: 'better', diff: 8 });
    expect(progress(run([58, 59, 58, 59, 50, 51, 50, 51]), avg).state).toBe('worse');
    expect(progress(run([45, 62, 50, 58, 47, 63, 52, 57]), avg).state).toBe('same');
    expect(progress(run([50, 50, 50, 50, 50, 50, 50, 50]), avg).state).toBe('same');
  });
  it('wertet weniger Versuche bei Check80 als besser', () => {
    const l = [5, 5.1, 5, 5.1, 3, 3.1, 3, 3.1].map((v, i): Rec => ({ date: addDays('2026-10-01', i), type: 'c80', source: 'train', y: 0, s: { n: 10, total: 10, visits: v * 10, darts: 90, first: 0, coD: 0 } }));
    expect(progress(l, PROGRESS.c80[0]).state).toBe('better');
  });
  it('überspringt Tage ohne Wert, z. B. ohne Darts aufs Doppel', () => {
    expect(buckets(run([50]), PROGRESS.x01[3], 'month')).toEqual([]);
    expect(progress(run([50]), PROGRESS.x01[3])).toEqual({ state: 'few', missing: 8 });
  });
});
