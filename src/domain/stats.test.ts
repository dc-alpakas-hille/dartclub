import { describe, expect, it } from 'vitest';
import { kpis, type Rec } from './stats';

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
