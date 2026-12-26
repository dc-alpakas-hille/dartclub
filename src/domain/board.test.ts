import { describe, expect, it } from 'vitest';
import { adopt, applyState, asHits, boardVisit, closeTurn, detach, fromBoard, newTurn, recog, recogPct, reopen, setEntry, turnCall, turnDarts, visitCall, type BoardDart, type BoardState } from './board';
import type { Game, GameType } from './types';

const B = (sector: number, ring: string): BoardDart => ({ sector, ring });
const T20 = B(20, 'treble'), S5 = B(5, 'single_outer'), MISS = B(0, 'miss'), BAD = B(0, '');
const st = (visit: string | null, darts: BoardDart[], event = 'throw_detected'): BoardState => ({ type: 'state', event, status: 'throw', visit, n_darts: darts.length, darts });
const game = (type: GameType, cfg: any, pids = ['a', 'b']): Game => ({ id: 'g', type, cfg, pids, visits: [], startedAt: '', inputMode: 'visit' });
const x01 = (start = 501) => game('x01', { start, legs: 1, dout: true });

describe('Board: Felder', () => {
  it('übersetzt alle Ringe', () => {
    expect([T20, S5, B(7, 'single_inner'), B(16, 'double'), B(25, 'bull'), B(25, 'outer_bull'), MISS].map(fromBoard)).toEqual(['T20', 'S5', 'S7', 'D16', 'D25', 'S25', 'M']);
  });
  it('nicht lesbare Darts sind keine Fehlwürfe', () => { expect(fromBoard(BAD)).toBeNull(); });
});

describe('Board: laufende Aufnahme', () => {
  it('übernimmt Darts einzeln und bucht erst beim Ziehen', () => {
    const t = newTurn();
    expect(applyState(t, st('v1', [T20]))).toBe('changed');
    expect(applyState(t, st('v1', [T20]))).toBe('none');
    applyState(t, st('v1', [T20, S5, MISS]));
    expect(turnDarts(t)).toEqual(['T20', 'S5', 'M']);
    expect(applyState(t, st('v1', [T20, S5, MISS], 'takeout_started'))).toBe('none');
    expect(applyState(t, st('v2', [], 'visit_complete'))).toBe('end');
  });
  it('Korrektur von Hand bleibt, Korrektur in OpenDarts kommt an', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20, S5]));
    setEntry(t, 0, 'S20');
    applyState(t, st('v1', [T20, B(12, 'single_outer')], 'throw_corrected'));
    expect(turnDarts(t)).toEqual(['S20', 'S12']);
  });
  it('nachgetragener Dart verschiebt die folgenden Board-Darts nicht', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20]));
    setEntry(t, 1, 'S1');
    applyState(t, st('v1', [T20, S5]));
    expect(turnDarts(t)).toEqual(['T20', 'S1', 'S5']);
  });
  it('höchstens drei Darts', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20, T20, T20, S5]));
    expect(turnDarts(t)).toHaveLength(3);
  });
  it('von Hand gebuchte Aufnahme zählt beim Ziehen nicht doppelt', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20, T20, T20]));
    closeTurn(t);
    expect(applyState(t, st('v1', [T20, T20, T20], 'takeout_started'))).toBe('none');
    expect(applyState(t, st('v2', [], 'visit_complete'))).toBe('none');
    expect(applyState(t, st('v2', [S5]))).toBe('changed');
    expect(turnDarts(t)).toEqual(['S5']);
  });
  it('Reset in OpenDarts verwirft nur die Board-Darts', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20])); setEntry(t, 1, 'S1');
    expect(applyState(t, st('v2', [], 'manual_reset'))).toBe('changed');
    expect(turnDarts(t)).toEqual(['S1']);
  });
  it('nach Rückgängig gilt der Zwischenstand der App', () => {
    const t = newTurn(), g = x01();
    g.buf = ['T20', 'S5'];
    adopt(g, t);
    applyState(t, st('v3', [MISS]));
    expect(turnDarts(t)).toEqual(['T20', 'S5', 'M']);
  });
  it('ohne Board eingetragene Darts zählen nach dem Wiederverbinden nicht doppelt', () => {
    const t = { ...newTurn(), manual: true };
    expect(applyState(t, st('v1', [T20, S5], 'hello'))).toBe('none');
    expect(applyState(t, st('v2', [], 'visit_complete'))).toBe('none');
    expect(applyState(t, st('v2', [S5]))).toBe('changed');
  });
  it('nach Neuladen der App geht dieselbe Aufnahme weiter', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20]));
    const again = JSON.parse(JSON.stringify(t));
    applyState(again, st('v1', [T20, S5], 'hello'));
    expect(turnDarts(again)).toEqual(['T20', 'S5']);
  });
  it('verpasstes Ziehen (Verbindung weg) überschreibt keine alten Darts', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20, T20]));
    applyState(t, st('v2', [S5]));
    expect(turnDarts(t)).toEqual(['T20', 'T20', 'S5']);
  });
});

describe('Board: Aufnahme buchen', () => {
  it('X01: Punkte, fehlende Darts sind daneben', () => {
    expect(boardVisit(x01(), ['T20', 'S5'])).toMatchObject({ score: 65, darts: ['T20', 'S5', 'M'], dartsThrown: 3, bust: false });
  });
  it('X01: Check mit zwei Darts, dritter Dart zählt nicht', () => {
    expect(boardVisit(x01(40), ['S20', 'D10', 'S1'])).toMatchObject({ finish: true, score: 40, dartsThrown: 2, darts: ['S20', 'D10'] });
  });
  it('X01: überworfen', () => {
    expect(boardVisit(x01(20), ['T20'])).toMatchObject({ bust: true, score: 0, dartsThrown: 3 });
  });
  it('Check80: Einzeldarts ergeben Check oder kein Check', () => {
    const g = game('c80', { rounds: 1, targets: [40] }, ['a']);
    expect(boardVisit(g, ['D20'])).toMatchObject({ finish: true, dartsThrown: 1 });
    expect(boardVisit(g, ['S20', 'S1', 'M'])).toMatchObject({ finish: false });
  });
  it('Around the Clock: jeder Treffer rückt weiter', () => {
    expect(asHits(game('atc', { v: 'D' }), ['D1', 'S2', 'D2'])).toEqual(['D1', 'M', 'D2']);
    expect(asHits(game('atc', { v: 'S' }), ['T1', 'D2', 'S9'])).toEqual(['S1', 'S2', 'M']);
  });
  it('Around the Clock: Feld wechselt erst nach genug Treffern', () => {
    expect(asHits(game('atc', { v: 'S', hits: 2 }), ['T1', 'S1', 'D2'])).toEqual(['S1', 'S1', 'S2']);
    expect(asHits(game('atc', { v: 'D', hits: 2 }), ['D1', 'S1', 'D2'])).toEqual(['D1', 'M', 'M']);
  });
  it('Around the Clock nur Single: Doppel, Triple und Bullseye zählen nicht', () => {
    expect(asHits(game('atc', { v: 'E' }), ['T1', 'S1', 'D2'])).toEqual(['M', 'S1', 'M']);
  });
  it('Around the World: nur das Feld der Runde bringt Punkte', () => {
    expect(boardVisit(game('wu', { rounds: 10 }), ['T7', 'T7', 'D7'])).toMatchObject({ score: 4, dartsThrown: 3 });
    expect(boardVisit(game('wu', { rounds: 10 }), ['S25', 'D25'])).toMatchObject({ score: 4, darts: ['S25', 'D25', 'M'] });
    expect(boardVisit(game('atw', {}), ['T1', 'S20'])).toMatchObject({ score: 3, darts: ['T1', 'S20', 'M'] });
  });
  it("Bob's 27: alle drei Darts auf dasselbe Doppel", () => {
    expect(boardVisit(game('bob', {}), ['D1', 'D1', 'D2'])).toMatchObject({ score: 2 });
  });
  it('Highscore und Cricket', () => {
    expect(boardVisit(game('hs', { rounds: 10 }), ['T20', 'T20', 'T20']).score).toBe(180);
    expect(boardVisit(game('cri', { rounds: 20 }), ['T20', 'S5', 'D25']).score).toBe(5);
  });
});

describe('Board: Ansage', () => {
  const call = (g: Game, ...d: BoardDart[]) => { const t = newTurn(); applyState(t, st('v1', d)); return turnCall(g, t); };
  it('sagt nach dem dritten Dart die Summe an', () => {
    expect(call(x01(), T20, S5)).toBeNull();
    expect(call(x01(), T20, S5, MISS)).toBe('65');
    expect(call(x01(), T20, T20, T20)).toBe('180');
    expect(call(x01(), MISS, MISS, MISS)).toBe('0');
  });
  it('sagt Überwerfen und Check sofort an', () => {
    expect(call(x01(41), T20)).toBe('bust');
    expect(call(x01(40), B(20, 'double'))).toBe('40');
  });
  it('wartet bei nicht erkanntem Dart auf die Korrektur', () => { expect(call(x01(), T20, S5, BAD)).toBeNull(); });
  it('gleiche Ansage beim Buchen, damit sie nicht doppelt kommt', () => {
    const g = x01(), t = newTurn();
    applyState(t, st('v1', [T20, S5, MISS]));
    expect(visitCall(g, boardVisit(g, turnDarts(t)))).toBe(turnCall(g, t));
  });
  it('schweigt, wo keine Punkte geworfen werden', () => {
    expect(call(game('cri', { rounds: 20 }), T20, T20, T20)).toBeNull();
    expect(call(game('atc', { v: 'S' }), T20, T20, T20)).toBeNull();
    expect(call(game('hs', { rounds: 10 }), T20, T20, S5)).toBe('125');
  });
});

describe('Board: neu einlesen', () => {
  it('behält die erkannten Darts, der Reset wirft sie nicht weg', () => {
    const t = newTurn();
    applyState(t, st('v1', [T20, S5]));
    detach(t);
    expect(applyState(t, st('v2', [], 'manual_reset'))).toBe('none');
    expect(applyState(t, st('v1', [T20, S5]))).toBe('none');      // verspätete Meldung zur alten Aufnahme
    expect(turnDarts(t)).toEqual(['T20', 'S5']);
    applyState(t, st('v2', [MISS]));
    expect(turnDarts(t)).toEqual(['T20', 'S5', 'M']);
  });
});

describe('Board: Erkennungsquote', () => {
  const read = (...ds: BoardDart[]) => { const t = newTurn(); applyState(t, st('v1', ds)); return t; };
  it('unveränderte Darts sind richtig erkannt', () => { expect(recog(read(T20, S5, MISS).entries)).toEqual({ n: 3, bad: 0 }); });
  it('korrigiert, nachgetragen und nicht lesbar zählen als Fehler', () => {
    const t = read(T20, BAD); setEntry(t, 0, 'S20'); setEntry(t, 2, 'S1');
    expect(recog(t.entries)).toEqual({ n: 3, bad: 3 });
    setEntry(t, 1, 'S7');
    expect(recog(t.entries).bad).toBe(3);
  });
  it('zurück auf den erkannten Wert ist kein Fehler', () => {
    const t = read(T20); setEntry(t, 0, 'S20'); setEntry(t, 0, 'T20');
    expect(recog(t.entries)).toEqual({ n: 1, bad: 0 });
  });
  it('Korrektur in OpenDarts zählt, auch nach Neuladen der App', () => {
    const c = { ...S5, corrected: true }, t = read(T20);
    applyState(t, st('v1', [c], 'throw_corrected'));
    expect(recog(t.entries)).toEqual({ n: 1, bad: 1 });
    expect(recog(read(c).entries)).toEqual({ n: 1, bad: 1 });
  });
  it('vor dem Verbinden getippte Darts zählen nicht', () => {
    const t = newTurn(), g = x01(); g.buf = ['T20']; adopt(g, t); applyState(t, st('v1', [S5]));
    expect(recog(t.entries)).toEqual({ n: 1, bad: 0 });
  });
  it('neu eingelesenes Board behält die Herkunft', () => {
    const t = read(T20, S5); detach(t); setEntry(t, 2, 'S1');
    expect(recog(t.entries)).toEqual({ n: 3, bad: 1 });
  });
  it('zurückgeholte Aufnahme: Korrektur zählt, aufgefüllte Darts erst nach dem Nachtragen', () => {
    const t = read(T20, S5), saved = t.entries;
    closeTurn(t); reopen(t, saved, 3);
    expect(turnDarts(t)).toEqual(['T20', 'S5', 'M']);
    expect(recog(t.entries)).toEqual({ n: 2, bad: 0 });
    setEntry(t, 0, 'S20'); setEntry(t, 2, 'S1');
    expect(recog(t.entries)).toEqual({ n: 3, bad: 2 });
    applyState(t, st('v2', [MISS]));
    expect(turnDarts(t)).toEqual(['S20', 'S5', 'S1']);
  });
  it('Prozent mit einer Nachkommastelle, mit Fehlern nie 100 %', () => {
    expect(recogPct({ n: 312, bad: 4 })).toEqual({ ok: '98,7 %', bad: '1,3 %' });
    expect(recogPct({ n: 90, bad: 0 })).toEqual({ ok: '100,0 %', bad: '0,0 %' });
    expect(recogPct({ n: 5000, bad: 1 })).toEqual({ ok: '99,9 %', bad: '0,1 %' });
  });
});
