import { describe, expect, it } from 'vitest';
import { applyState, newTurn, setEntry, spotsOf, type BoardState } from './board';
import { allSpots, density, fieldAt, fieldCounts } from './heat';

describe('Heatmap', () => {
  it('ordnet Einstiche dem Feld zu (x rechts, y oben)', () => {
    expect(([[0, 0], [10, 0], [0, 103], [0, 166], [0, 50], [103, 0], [0, -103], [-103, 0], [-32, 98], [0, 180]] as [number, number][]).map(fieldAt))
      .toEqual(['D25', 'S25', 'T20', 'D20', 'S20', 'T6', 'T3', 'T11', 'T5', 'M']);
    expect(fieldAt([-5, 103])).toBe('T20');
  });
  it('zählt Felder, häufigste zuerst, ohne nicht erkannte Darts', () => {
    const s = allSpots([{ spots: [[0, 50], null, [0, 103]] }, {}, { spots: [[1, 103]] }]);
    expect(fieldCounts(s)).toEqual([{ d: 'T20', n: 2 }, { d: 'S20', n: 1 }]);
  });
  it('Dichte: am höchsten, wo die meisten Darts stecken, oben rechts bleibt oben rechts', () => {
    const size = 206, g = density([[100, 100], [100, 100], [-100, -100]], size, 206);
    const at = (x: number, y: number) => g[Math.floor((206 - y) / 2) * size + Math.floor((x + 206) / 2)];
    expect(at(100, 100)).toBeCloseTo(1);
    expect(at(-100, -100)).toBeCloseTo(0.5, 1);
    expect(at(100, -100)).toBe(0);
    expect(density([], 4, 206).every(v => v === 0)).toBe(true);
  });
  it('übernimmt Einstiche vom Board, korrigierte und nachgetragene Darts nicht', () => {
    const t = newTurn();
    const s: BoardState = { type: 'state', event: 'throw', status: 'throw', visit: 'v1', n_darts: 2, darts: [{ sector: 20, ring: 'treble', xy: [1, 103] }, { sector: 5, ring: 'single_outer', xy: [-40, 130] }] };
    applyState(t, s);
    expect(spotsOf(t.entries)).toEqual([[1, 103], [-40, 130]]);
    setEntry(t, 1, 'S20'); setEntry(t, 2, 'S1');
    expect(spotsOf(t.entries)).toEqual([[1, 103], null, null]);
    setEntry(t, 0, 'T1');
    expect(spotsOf(t.entries)).toBeUndefined();
  });
});
