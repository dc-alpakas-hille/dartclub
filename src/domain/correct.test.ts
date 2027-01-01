import { describe, expect, it } from 'vitest';
import { correctVisit, gameBefore } from './correct';
import { c80State, c80Visit, currentPlayer, hitState, hitVisit, hsState, hsVisit, x01BullVisit, x01State, x01VisitFromDarts, x01VisitFromTotal } from './engine';
import type { Dart, Game, GameType } from './types';

const game = (type: GameType, cfg: any, pids = ['a', 'b']): Game => ({ id: 'g', type, cfg, pids, visits: [], startedAt: '', inputMode: 'visit' });
const x01 = (scores: number[], start = 501, legs = 2): Game => {
  const g = game('x01', { start, legs, dout: true });
  for (const n of scores) g.visits.push(x01VisitFromTotal(g, n));
  return g;
};
const total = (g: Game, i: number, n: number) => correctVisit(g, i, x01VisitFromTotal(gameBefore(g, i), n));
const darts = (g: Game, i: number, d: Dart[]) => correctVisit(g, i, x01VisitFromDarts(gameBefore(g, i), d)!);

describe('Frühere Aufnahme korrigieren', () => {
  it('X01: spätere Aufnahmen bleiben, der Rest wird neu gerechnet', () => {
    const g = x01([60, 100, 45, 81, 26, 41]), c = total(g, 0, 100), s = x01State({ ...g, visits: c.visits });
    expect(c).toMatchObject({ cut: 0, bust: 0, unsure: 0 });
    expect(c.visits.map(v => v.score)).toEqual([100, 100, 45, 81, 26, 41]);
    expect(c.visits.map(v => v.seq)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(c.visits[4].restBefore).toBe(356);
    expect([s.players.a.rest, s.players.b.rest, s.turn]).toEqual([330, 279, 0]);
    expect(g.visits[0].score).toBe(60);
  });
  it('X01: wird die Aufnahme zum Check, fällt der Rest weg', () => {
    const c = total(x01([180, 60, 81, 60, 1, 26], 301), 2, 121);
    expect(c.cut).toBe(3);
    expect(c.visits[2].finish).toBe(true);
  });
  it('X01: ein Check, der nicht mehr aufgeht, fällt samt dem nächsten Leg weg', () => {
    const g = x01([180, 60, 81, 60, 40, 26, 30], 301), c = total(g, 2, 61);
    expect(c.cut).toBe(3);
    expect(x01State({ ...g, visits: c.visits }).players.a.rest).toBe(60);
  });
  it('X01: neu überworfen und unbekannte Punkte werden gemeldet', () => {
    expect(total(x01([180, 60, 61, 60, 50], 301), 2, 81)).toMatchObject({ cut: 0, bust: 1 });
    expect(total(x01([180, 60, 81, 60, 50], 301), 2, 61)).toMatchObject({ cut: 0, unsure: 1 });
  });
  it('X01: Einzeldarts werden mit dem neuen Rest neu gewertet', () => {
    const g = game('x01', { start: 101, legs: 1, dout: true }, ['a']);
    g.visits.push(x01VisitFromDarts(g, ['T20', 'M', 'M'])!, { ...x01VisitFromDarts({ ...g, visits: g.visits }, ['S20', 'S5', 'M'])!, seq: 1 });
    const c = darts(g, 0, ['S20', 'M', 'M']);
    expect(c.visits[1]).toMatchObject({ seq: 1, bust: false, finish: false, score: 25 });
    expect(x01State({ ...g, visits: c.visits }).players.a.rest).toBe(56);
  });
  it('X01: überworfene Aufnahme vom Board kennt alle drei Darts', () => {
    const g = game('x01', { start: 101, legs: 1, dout: true }, ['a']);
    g.visits.push(x01VisitFromDarts(g, ['T20', 'M', 'M'])!);
    g.visits.push(x01VisitFromDarts(g, ['T20'])!);
    g.reads = { 1: [{ d: 'T20', src: 'T20' }, { d: 'S1', src: 'S1' }, { d: 'M', src: 'M' }] };
    expect(darts(g, 0, ['S20', 'M', 'M']).visits[1]).toMatchObject({ bust: false, score: 61 });
  });
  it('X01: Ausbullen bleibt beim Gewinner', () => {
    const g = x01(Array(34).fill(1), 501, 2);
    g.visits.push(x01BullVisit(g, 'b'));
    g.cfg = { ...g.cfg, bull51: true } as Game['cfg'];
    const c = total(g, 0, 60);
    expect(c.cut).toBe(0);
    expect(x01State({ ...g, visits: c.visits }).players.b.legs).toBe(1);
  });
  it('Highscore: nur die eine Aufnahme ändert sich', () => {
    const g = game('hs', { rounds: 10 });
    for (const n of [60, 41, 100]) g.visits.push(hsVisit(g, n));
    const c = correctVisit(g, 1, hsVisit(gameBefore(g, 1), 140));
    expect(hsState({ ...g, visits: c.visits }).players).toMatchObject({ a: { pts: 160 }, b: { pts: 140 } });
  });
  it('Around the Clock: spätere Treffer bleiben Treffer und rücken ein Feld weiter', () => {
    const g = game('atc', { v: 'D' }, ['a']);
    g.visits.push(hitVisit(g, ['D1', 'M', 'M'])); g.visits.push(hitVisit(g, ['M', 'D2', 'D3']));
    const c = correctVisit(g, 0, hitVisit(gameBefore(g, 0), ['D1', 'D2', 'M']));
    expect(c.visits[1].darts).toEqual(['M', 'D3', 'D4']);
    expect(hitState({ ...g, visits: c.visits }).players.a.hits).toBe(4);
  });
  it('Check80: Ergebnis bleibt, gilt für die neue Zahl', () => {
    const g = game('c80', { rounds: 3, targets: [40, 60, 32] }, ['a']);
    g.visits.push(c80Visit(g, 0)); g.visits.push(c80Visit(g, 1));
    const c = correctVisit(g, 0, c80Visit(gameBefore(g, 0), 1));
    expect(c.visits[1]).toMatchObject({ target: 60, dartsThrown: 2, finish: true });
    expect(c80State({ ...g, visits: c.visits }).players.a.idx).toBe(2);
    expect(currentPlayer({ ...g, visits: c.visits })).toBe('a');
  });
});
