import { describe, expect, it } from 'vitest';
import { visits3k } from './visits3k';

const T = (i: number, total: number, n = 3) => ({ indexInLeg: i, dart1: 0, dart2: 0, dart3: 0, multiplicator1: 0, multiplicator2: 0, multiplicator3: 0, total, numberOfDarts: n, checked: false });

describe('visits3k', () => {
  it('liest die Aufnahmen beider Seiten je Leg (Format aus 3K, ODL-Doppel)', () => {
    const json = { statistics: [
      { displayName: 'Jan Schmidt & Gerrit Hanschke', type: 'MATCH', legIndex: -1, statisticThrows: [] },
      { displayName: 'Jan Schmidt & Gerrit Hanschke', type: 'LEG', legIndex: 1, setIndex: 0, statisticThrows: [T(2, 134), T(1, 100)] },
      { displayName: 'Jan Schmidt & Gerrit Hanschke', type: 'LEG', legIndex: 0, setIndex: 0, statisticThrows: [T(1, 60), T(2, 115), T(3, 58), T(4, 100), T(5, 128), T(6, 40, 2)] },
      { displayName: 'Benjamin Schott & Jonas Niermeyer', type: 'LEG', legIndex: 0, setIndex: 0, statisticThrows: [T(1, 140), T(2, 81)] },
    ] };
    // Reihenfolge der Namen in der Paarung egal
    const v = visits3k(json, 'Gerrit Hanschke & Jan Schmidt', 'Benjamin Schott & Jonas Niermeyer')!;
    expect(v.s![0].map(x => x.p)).toEqual([60, 115, 58, 100, 128, 40]);
    expect(v.s![0][5].n).toBe(2);
    expect(v.s![1].map(x => x.p)).toEqual([100, 134]);
    expect(v.o![0].map(x => x.p)).toEqual([140, 81]);
  });
  it('ohne Aufnahmen: null', () => {
    expect(visits3k({ statistics: [{ displayName: 'A', type: 'LEG', legIndex: 0 }] }, 'A', 'B')).toBeNull();
  });
  it('einzelne Darts, wenn 3K sie kennt', () => {
    const t = { ...T(1, 100, 2), dart1: 20, multiplicator1: 3, dart2: 20, multiplicator2: 2 };
    expect(visits3k({ statistics: [{ displayName: 'A', type: 'LEG', legIndex: 0, statisticThrows: [t] }] }, 'A', 'B')!.s![0][0].t).toEqual(['T20', 'D20']);
  });
});
