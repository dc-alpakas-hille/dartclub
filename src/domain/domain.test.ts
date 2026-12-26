import { describe, expect, it } from 'vitest';
import { checkoutRoute } from './checkout';
import {
  criState, criVisit, hitState, hitTargetDart, hitVisit, summarize, winnerOf,
  x01CheckTotal, x01EvalDarts, x01State, x01VisitFromDarts, x01VisitFromTotal,
} from './engine';
import { derive, moveInGroups, readyMatches, suggestBo, withEntrant, type TourCfg, type TourResult, type Tournament } from './tournament';
import type { AtcSummary, Game, X01Summary } from './types';

const x01 = (pids = ['a'], start = 301, legs = 1, dout = true): Game =>
  ({ id: 'g', type: 'x01', cfg: { start, legs, dout }, pids, visits: [], startedAt: '', inputMode: 'visit' });

describe('Checkout-Wege', () => {
  it('kennt die Klassiker', () => {
    expect(checkoutRoute(170)).toEqual(['T20', 'T20', 'Bull']);
    expect(checkoutRoute(100)).toEqual(['T20', 'D20']);
    expect(checkoutRoute(40)).toEqual(['D20']);
    expect(checkoutRoute(169)).toBeNull();
    expect(checkoutRoute(1)).toBeNull();
  });
});

describe('X01 mit Summeneingabe', () => {
  it('zählt runter, erkennt Bust und Finish', () => {
    const g = x01();
    g.visits.push(x01VisitFromTotal(g, 180));
    expect(x01State(g).players.a.rest).toBe(121);
    expect(x01CheckTotal(g, 140).kind).toBe('bust');
    g.visits.push(x01VisitFromTotal(g, 140));
    expect(x01State(g).players.a.rest).toBe(121);
    const chk = x01CheckTotal(g, 121);
    expect(chk).toMatchObject({ kind: 'finish', minDarts: 3 });
    g.visits.push(x01VisitFromTotal(g, 121, 3, 1));
    expect(winnerOf(g)).toBe('a');
    const s = summarize(g).a as X01Summary;
    expect(s).toMatchObject({ pts: 301, darts: 9, n60: 0, n80: 0, n180: 1, coH: 1, coD: 1, hi: 121, best: 9, legsW: 1, legsP: 1 });
  });
  it('zählt 60+ und 80+ getrennt von 100+', () => {
    const g = x01();
    for (const n of [59, 60, 79, 80]) g.visits.push(x01VisitFromTotal(g, n));
    expect(summarize(g).a).toMatchObject({ n60: 2, n80: 1, n100: 0 });
  });
  it('unbekannte Doppel-Darts (-1) zählen nicht in die Checkout-Quote, Rest bleibt richtig', () => {
    const g = x01();
    g.visits.push(x01VisitFromTotal(g, 180));
    g.visits.push(x01VisitFromTotal(g, 81, 3, -1));          // auf 40, Doppel verfehlt, unbekannt wie oft
    g.visits.push(x01VisitFromTotal(g, 40, 2, -1));
    const s = summarize(g).a as X01Summary;
    expect(s).toMatchObject({ pts: 301, darts: 8, coH: 0, coD: 0, legsW: 1, hi: 40 });
  });
  it('lehnt unmögliche Aufnahmen ab', () => {
    expect(x01CheckTotal(x01(), 179).kind).toBe('invalid');
  });
  it('wechselt Spieler und Legs korrekt', () => {
    const g = x01(['a', 'b'], 101, 2);
    g.visits.push(x01VisitFromTotal(g, 60));
    g.visits.push(x01VisitFromTotal(g, 1));
    g.visits.push(x01VisitFromTotal(g, 41, 2, 1));            // a checkt 41
    const s = x01State(g);
    expect(s.players.a.legs).toBe(1);
    expect(s.leg).toBe(1);
    expect(g.pids[s.turn]).toBe('b');                         // b beginnt Leg 2
    expect(s.players.b.rest).toBe(101);
  });
});

describe('X01 mit Einzeldarts', () => {
  it('erkennt Finish nur auf Doppel und zählt Darts aufs Doppel', () => {
    const g = x01(['a'], 61);
    expect(x01EvalDarts(g, ['S20'])).toMatchObject({ state: 'open', rest: 41 });
    expect(x01VisitFromDarts(g, ['S20'])).toBeNull();
    const v = x01VisitFromDarts(g, ['S1', 'S20', 'D20'])!;
    expect(v).toMatchObject({ finish: true, score: 61, dartsThrown: 3, doubleDarts: 1, darts: ['S1', 'S20', 'D20'] });
  });
  it('beendet die Aufnahme sofort bei Bust', () => {
    const g = x01(['a'], 40);
    const v = x01VisitFromDarts(g, ['S20', 'S19'])!;
    expect(v).toMatchObject({ bust: true, score: 0, doubleDarts: 2 });
  });
  it('Finish mit dem ersten Dart', () => {
    const g = x01(['a'], 50);
    expect(x01VisitFromDarts(g, ['D25'])).toMatchObject({ finish: true, dartsThrown: 1, doubleDarts: 1 });
  });
  it('Single Out', () => {
    const g = x01(['a'], 20, 1, false);
    expect(x01VisitFromDarts(g, ['S20'])).toMatchObject({ finish: true, doubleDarts: 0 });
  });
});

describe('Cricket', () => {
  it('schließt Felder und punktet nur auf offenen Feldern des Gegners', () => {
    const g: Game = { id: 'c', type: 'cri', cfg: { rounds: 20 }, pids: ['a', 'b'], visits: [], startedAt: '', inputMode: 'darts' };
    g.visits.push(criVisit(g, ['T20', 'T20', 'M']));
    expect(criState(g).players.a).toMatchObject({ pts: 60, marks: 6 });
    g.visits.push(criVisit(g, ['T20', 'S5', 'M']));
    g.visits.push(criVisit(g, ['T20', 'M', 'M']));
    expect(criState(g).players.a.pts).toBe(60);              // b hat 20 geschlossen
  });
});

describe('Around the Clock und Bob\'s 27', () => {
  it('ATC: Einzeldarts zählen bis zum Ende, Darts am Schluss genau', () => {
    const g: Game = { id: 't', type: 'atc', cfg: { v: 'D' }, pids: ['a'], visits: [], startedAt: '', inputMode: 'darts' };
    for (let i = 0; i < 6; i++) g.visits.push(hitVisit(g, 3));
    g.visits.push(hitVisit(g, 2));                             // 20 Felder geschafft
    expect(hitTargetDart(g, hitState(g).players.a.i)).toBe('D25');
    g.visits.push(hitVisit(g, ['M', 'D25', 'M']));
    expect(hitState(g).players.a).toMatchObject({ done: true, darts: 23 });
    expect(winnerOf(g)).toBe('a');
  });
  it('ATC mit Trefferzahl: jedes Feld mehrmals, überzählige Treffer gelten fürs nächste', () => {
    const g: Game = { id: 'w', type: 'atc', cfg: { v: 'T', hits: 2 }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(hitVisit(g, 1));
    expect(atcAt(g)).toEqual({ i: 0, got: 1, done: false });
    g.visits.push(hitVisit(g, 2));                             // zweiter Treffer auf T1, erster auf T2
    expect(atcAt(g)).toEqual({ i: 1, got: 1, done: false });
    expect(hitTargetDart(g, 1)).toBe('T2');
    for (let i = 0; i < 12; i++) g.visits.push(hitVisit(g, 3));
    g.visits.push(hitVisit(g, 2));                             // 41 von 42 Treffern
    expect(atcAt(g)).toEqual({ i: 20, got: 1, done: false });
    g.visits.push(hitVisit(g, ['M', 'D25', 'M']));
    expect(hitState(g).over).toBe(true);
    expect(summarize(g).a).toEqual({ hits: 42, darts: 16 * 3 - 1, fin: 1, need: 2, v: 'T', per: undefined });
  });
  it('ATC: Darts je Zahl, auch über die Aufnahme hinweg', () => {
    const g: Game = { id: 'p', type: 'atc', cfg: { v: 'S', hits: 2 }, pids: ['a'], visits: [], startedAt: '', inputMode: 'darts' };
    g.visits.push(hitVisit(g, ['S1', 'M', 'M']));
    g.visits.push(hitVisit(g, ['M', 'S1', 'S2']));
    g.visits.push(hitVisit(g, 0));                             // als Summe, aber eindeutig
    const s = summarize(g).a as AtcSummary;
    expect(s.per).toEqual([[1, 5, 2], [2, 4, 1]]);
    const rec = { date: '', type: 'atc' as const, source: 'train' as const, s, y: 0 };
    expect(atcNumbers([rec, rec], 'S')).toEqual({ games: 2, rows: [{ n: 1, darts: 10, hits: 4 }, { n: 2, darts: 8, hits: 2 }] });
    expect(atcNumbers([rec], 'D').games).toBe(0);
    g.visits.push(hitVisit(g, 1));                             // 1 von 3: unbekannt, welcher Dart getroffen hat
    expect((summarize(g).a as AtcSummary).per).toBeUndefined();
  });
  it('Around the World: je Feld eine Aufnahme, Punkte 1/2/3', () => {
    const g: Game = { id: 'w', type: 'atw', cfg: {}, pids: ['a', 'b'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(atwVisit(g, ['T1', 'D1', 'T20']));           // 3 + 2, die 20 zählt nicht
    expect(g.visits[0]).toMatchObject({ playerId: 'a', score: 5, target: 0 });
    g.visits.push(atwVisit(g, 0));
    expect(atwVisit(g, ['S1', 'S2', 'M'])).toMatchObject({ playerId: 'a', score: 1, target: 1 });   // weiter, auch ohne Treffer
    for (let r = 1; r < 20; r++) { g.visits.push(atwVisit(g, 1)); g.visits.push(atwVisit(g, 1)); }
    expect(() => atwVisit(g, 7)).toThrow();                    // Bull: höchstens 6
    g.visits.push(atwVisit(g, ['D25', 'S25', 'M']));
    expect(atwState(g).over).toBe(false);
    g.visits.push(atwVisit(g, 6));
    expect(atwState(g)).toMatchObject({ over: true, winner: 'a' });
    expect(summarize(g).a).toMatchObject({ pts: 27, darts: 63, rounds: 21 });
    expect(atwNumbers([{ date: '', type: 'atw', source: 'train', s: summarize(g).a, y: 0 }])[20]).toEqual({ n: 25, played: 1, pts: 3, best: 3 });
  });
  it('Around the World nach alten Regeln läuft als Around the Clock weiter', () => {
    const g = { id: 'w', type: 'atw', cfg: { v: 'S', hits: 3 }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' } as unknown as Game;
    expect(upgradeGame(g).type).toBe('atc');
    expect(upgradeGame({ ...g, cfg: {} }).type).toBe('atw');
  });
  it('Warmup: Ziele nach dem 1. Dart', () => {
    expect(wuTarget([])).toBe('S25');
    expect([wuTarget(['S25']), wuTarget(['D25', 'M'])]).toEqual(['S25', 'S25']);
    expect([wuTarget(['T7']), wuTarget(['S7', 'M']), wuTarget(['S7', 'T7'])]).toEqual(['T7', 'D7', 'D7']);
    expect([wuTarget(['M']), wuTarget(['S7', 'M', 'M'])]).toEqual([null, null]);
  });
  it('Warmup: Punkte je Runde', () => {
    const p = (...d: string[]) => wuPoints(wuHits(d));
    expect([p('S25', 'M', 'M'), p('D25', 'S25', 'M'), p('D25', 'D25', 'D25'), p('S25', 'S20', 'T20')]).toEqual([1, 4, 9, 1]);
    expect([p('S7', 'M', 'M'), p('S7', 'T7', 'M'), p('S7', 'M', 'D7'), p('S7', 'T7', 'D7')]).toEqual([0, 1, 1, 4]);
    expect([p('S7', 'D7', 'T7'), p('T7', 'S7', 'S25'), p('M', 'D25', 'D25')]).toEqual([0, 0, 0]);   // Reihenfolge: erst Triple, dann Doppel
  });
  it('Warmup: feste Rundenzahl, meiste Punkte gewinnt, Gleichstand ohne Sieger', () => {
    const g: Game = { id: 'u', type: 'wu', cfg: { rounds: 10 }, pids: ['a', 'b'], visits: [], startedAt: '', inputMode: 'visit' };
    const H = (s25: number, bull: number, t = 0, d = 0) => ({ s25, bull, t, d });
    for (const h of [H(2, 2), H(1, 0, 1), H(0, 0, 2), H(-1, 0)]) expect(() => wuVisit(g, h)).toThrow();
    g.visits.push(wuVisit(g, ['M', 'D25', 'M']));
    expect(g.visits[0]).toMatchObject({ playerId: 'a', score: 0, darts: ['M'], dartsThrown: 1 });
    g.visits.push(wuVisit(g, H(0, 0)));
    for (let r = 1; r < 10; r++) { g.visits.push(wuVisit(g, H(1, 0))); if (r < 9) g.visits.push(wuVisit(g, H(1, 0))); }
    expect(wuState(g).over).toBe(false);
    const tie = { ...g, visits: [...g.visits, wuVisit(g, H(1, 0))] };
    expect(wuState(tie)).toMatchObject({ over: true, winner: null });
    g.visits.push(wuVisit(g, ['S7', 'T7', 'D7']));
    expect(winnerOf(g)).toBe('b');
    expect(summarize(g).b).toEqual({ pts: 12, darts: 30, rounds: 10, n25: 8, nBull: 0, nT: 1, nD: 1 });
  });
  it('Warmup von Hand: Treffer bleiben gespeichert, Punkte wie bei Einzeldarts', () => {
    const g: Game = { id: 'u', type: 'wu', cfg: { rounds: 10 }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    for (const [h, score] of [[{ s25: 1, bull: 2, t: 0, d: 0 }, 7], [{ s25: 0, bull: 3, t: 0, d: 0 }, 9], [{ s25: 0, bull: 0, t: 1, d: 0 }, 1], [{ s25: 0, bull: 0, t: 1, d: 1 }, 4]] as const) {
      const v = wuVisit(g, h);
      expect(v).toMatchObject({ score, darts: undefined, dartsThrown: 3 });
      expect(wuUnpack(v.target)).toEqual(h);
    }
    expect(wuVisit(g, ['D25', 'S25', 'D25']).target).toBe(wuVisit(g, { s25: 1, bull: 2, t: 0, d: 0 }).target);
  });
  it("Bob's 27: raus bei 0", () => {
    const g: Game = { id: 'b', type: 'bob', cfg: {}, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(hitVisit(g, 0));   // 27-2 = 25
    g.visits.push(hitVisit(g, 0));   // 25-4 = 21
    g.visits.push(hitVisit(g, 0));   // 21-6 = 15
    g.visits.push(hitVisit(g, 0));   // 15-8 = 7
    g.visits.push(hitVisit(g, 0));   // 7-10 → raus
    expect(hitState(g).players.a.out).toBe(true);
    expect(summarize(g).a).toMatchObject({ score: 0, out: 1 });
  });
});

describe('Turniere', () => {
  const cfg = (fmt: TourCfg['fmt'], n: number): TourCfg => ({ fmt, groups: 2, adv: 2, bo: suggestBo(n), start: 501, dout: true, boards: 2, seed: 'avg' });
  const play = (t: Parameters<typeof derive>[0]) => {
    const res = new Map<string, TourResult>();
    for (let k = 0; k < 200; k++) {
      const v = derive(t, res), m = readyMatches(v)[0];
      if (!m) return v;
      const w = (m.bo + 1) / 2;
      res.set(m.key, { key: m.key, la: w, lb: k % w, board: null, pa: m.a, pb: m.b });
    }
    throw new Error('endet nicht');
  };
  const ids = (n: number) => Array.from({ length: n }, (_, i) => 'p' + i);
  it('K.-o. mit Freilosen', () => {
    const v = play({ id: 't', name: 'T', date: '', cfg: cfg('ko', 11), entrants: ids(11) });
    expect(v.done).toBe(true);
    expect(v.matches.filter(m => m.bye)).toHaveLength(5);
    expect(v.champ).toBe('p0');                               // Spieler a gewinnt immer → Setzplatz 1
  });
  it('Gruppen + K.-o. und Jeder gegen jeden', () => {
    expect(play({ id: 't', name: 'T', date: '', cfg: cfg('grp', 8), entrants: ids(8) }).done).toBe(true);
    const liga = play({ id: 't', name: 'T', date: '', cfg: cfg('liga', 5), entrants: ids(5) });
    expect(liga.matches).toHaveLength(10);
    expect(liga.done).toBe(true);
  });
  it('ignoriert Ergebnisse, die nicht mehr zur Paarung passen', () => {
    const t = { id: 't', name: 'T', date: '', cfg: cfg('ko', 4), entrants: ids(4) };
    const res = new Map<string, TourResult>([['k0-0', { key: 'k0-0', la: 3, lb: 0, board: null, pa: 'x', pb: 'y' }]]);
    expect(derive(t, res).matches[0].win).toBeNull();
  });
});

import { hsState, hsVisit } from './engine';
describe('Highscore', () => {
  it('zählt Runden reihum und ermittelt den Sieger', () => {
    const g: Game = { id: 'h', type: 'hs', cfg: { rounds: 2 }, pids: ['a', 'b'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(hsVisit(g, 60)); g.visits.push(hsVisit(g, 100));
    expect(hsState(g).turn).toBe(0);
    g.visits.push(hsVisit(g, ['T20', 'T20', 'T20'])); expect(hsState(g).over).toBe(false);
    g.visits.push(hsVisit(g, 45));
    const s = hsState(g);
    expect(s.over).toBe(true); expect(s.winner).toBe('a'); expect(s.players.a.pts).toBe(240);
    expect(summarize(g).a).toMatchObject({ pts: 240, darts: 6, n180: 1, hi: 180 });
    expect(summarize(g).a).toMatchObject({ n60: 1, n80: 0 });
    expect(summarize(g).b).toMatchObject({ n60: 0, n80: 0, n100: 1 });
    expect(() => hsVisit(g, 179)).toThrow();
  });
});

import { coState, liveDarts, x01VisitFromTotal as vt } from './engine';
describe('121 / 170', () => {
  it('„Aufnahme gesamt“: Darts der laufenden Aufnahme ändern den angezeigten Rest nicht', () => {
    for (const type of ['x01', 'c121', 'c170'] as const) {
      const g: Game = { id: 'g', type, cfg: type === 'x01' ? { start: 501, legs: 1, dout: true } : { attempts: 10, safe: true }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit', buf: ['T20', 'S20'] };
      expect(liveDarts(g)).toEqual([]);
      expect(liveDarts({ ...g, inputMode: 'darts' })).toEqual(['T20', 'S20']);
    }
    // Turnier und Computerwurf zählen weiter Dart für Dart herunter
    const x: Game = { ...x01(['a', 'bot:60:1'], 501), buf: ['T20'] };
    expect(liveDarts({ ...x, tournament: { id: 't', matchKey: 'k' } })).toEqual(['T20']);
    expect(liveDarts({ ...x, visits: [vt(x, 60)] })).toEqual(['T20']);
  });
  it('121: Check erhöht, Fehlversuch fällt auf Safehouse-Basis zurück', () => {
    const g: Game = { id: 'c', type: 'c121', cfg: { attempts: 5, safe: true }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(vt(g, 60)); g.visits.push(vt(g, 61, 3, 1));                  // 121 in 6 Darts
    expect(coState(g).players.a).toMatchObject({ target: 122, base: 121, checks: 1 });
    g.visits.push(x01VisitFromDarts(g, ['T20', 'T14', 'D10'])!); // 122 mit 3 Darts → Safehouse
    expect(coState(g).players.a).toMatchObject({ target: 123, base: 122 });
    g.visits.push(vt(g, 0)); g.visits.push(vt(g, 0)); g.visits.push(vt(g, 0));               // 123 verfehlt
    expect(coState(g).players.a).toMatchObject({ target: 122, rest: 122, att: 3, best: 122 });
  });
  it('170: jeder Versuch startet bei 170, Ende nach n Versuchen', () => {
    const g: Game = { id: 'd', type: 'c170', cfg: { attempts: 2 }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(vt(g, 100)); g.visits.push(vt(g, 30)); g.visits.push(vt(g, 0));
    expect(coState(g).players.a).toMatchObject({ rest: 170, att: 1, checks: 0 });
    g.visits.push(vt(g, 180)); expect(coState(g).players.a.rest).toBe(170); // überworfen
    g.visits.push(vt(g, 120)); g.visits.push(vt(g, 50, 1, 1));
    const s = coState(g); expect(s.over).toBe(true); expect(s.players.a.checks).toBe(1);
    expect(summarize(g).a).toMatchObject({ att: 2, checks: 1, cDarts: 7 });
  });
});

import { c80State, x01LegAvgs } from './engine';
describe('Check80', () => {
  it('Zahl bleibt bis zum Check, Runde wird zu Ende gespielt', () => {
    const g: Game = { id: 'e', type: 'c80', cfg: { rounds: 2, targets: [40, 61] }, pids: ['a', 'b'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(vt(g, 40, 1, 1));            // a checkt 40
    g.visits.push(vt(g, 20));                  // b verfehlt 40
    expect(c80State(g).players.b.target).toBe(40);
    g.visits.push(vt(g, 61, 2, 1));            // a checkt 61 → fertig, b darf noch
    let s = c80State(g); expect(s.over).toBe(false); expect(s.turn).toBe(1);
    g.visits.push(vt(g, 40, 1, 1));            // b checkt 40, hat aber noch nicht alle
    s = c80State(g); expect(s.over).toBe(true); expect(s.winner).toBe('a');
    expect(summarize(g).a).toMatchObject({ n: 2, total: 2, visits: 2, first: 2 });
  });
});
import { wuHits, wuPoints, wuUnpack, wuState, wuTarget, wuVisit, atcAt, atwState, atwVisit, c80Visit, upgradeGame } from './engine';
import { atcNumbers, atwNumbers, c80Numbers } from './stats';
describe('Check80 ohne Punkteeingabe', () => {
  it('zählt Versuche je Zahl', () => {
    const g: Game = { id: 'h', type: 'c80', cfg: { rounds: 2, targets: [40, 61] }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(c80Visit(g, 0)); g.visits.push(c80Visit(g, 0));
    expect(c80State(g).players.a.tries).toBe(2);
    g.visits.push(c80Visit(g, 1));                               // 40 im 3. Versuch
    expect(c80State(g).players.a.target).toBe(61);
    g.visits.push(c80Visit(g, 0));                               // 61 einmal versucht, dann abgebrochen
    const s = summarize(g).a as any;
    expect(s).toMatchObject({ n: 1, visits: 4, first: 0, coD: 0, per: [[40, 3, 1], [61, 1, 0]] });
    g.visits.push(c80Visit(g, 2));
    expect(c80State(g).over).toBe(true);
    expect((summarize(g).a as any).per).toEqual([[40, 3, 1], [61, 2, 1]]);
    const nums = c80Numbers([{ date: '', type: 'c80', source: 'train', s: summarize(g).a, y: 0 }]);
    expect(nums[0]).toEqual({ n: 40, played: 1, checked: 1, tries: 3, first: 0 });
  });
});
describe('X01 Leg-Average', () => {
  it('rechnet je Leg', () => {
    const g: Game = { id: 'f', type: 'x01', cfg: { start: 101, legs: 2, dout: true }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    g.visits.push(vt(g, 60)); g.visits.push(vt(g, 41, 3, 1)); g.visits.push(vt(g, 101, 3, 1));
    expect(x01LegAvgs(g).a.map(x => Math.round(x * 10) / 10)).toEqual([50.5, 101]);
  });
});

describe('Doppelversuche bei Summeneingabe', () => {
  it('fragt nach, wenn man in der Aufnahme in den Doppelbereich kam', () => {
    const g: Game = { id: 'g', type: 'x01', cfg: { start: 81, legs: 1, dout: true }, pids: ['a'], visits: [], startedAt: '', inputMode: 'visit' };
    expect(x01CheckTotal(g, 45)).toMatchObject({ kind: 'normal', askDouble: true });   // 81 → 36
    expect(x01CheckTotal(g, 20)).toMatchObject({ kind: 'normal', askDouble: false });  // 81 → 61
    const h: Game = { ...g, cfg: { start: 301, legs: 1, dout: true } };
    expect(x01CheckTotal(h, 260)).toMatchObject({ kind: 'invalid' });
    expect(x01CheckTotal(h, 140)).toMatchObject({ askDouble: false });                 // 301 nicht checkbar
  });
});

describe('K.-o. nach Gruppen', () => {
  it('kreuzt 1. gegen 4. und 2. gegen 3. der anderen Gruppe', () => {
    const ids = ['a1', 'b1', 'b2', 'a2', 'a3', 'b3', 'b4', 'a4'];   // Schlangenverteilung → A: a1 a2 a3 a4, B: b1 b2 b3 b4
    const t = { id: 't', name: 'T', date: '2026-12-09', entrants: ids, cfg: { fmt: 'grp', groups: 2, adv: 4, bo: { grp: 1, r: 1, qf: 1, sf: 1, f: 1 }, start: 501, dout: true, boards: 1, seed: 'avg' } } as any;
    // Gruppenspiele: wer in der Liste weiter vorn steht, gewinnt
    const rank = (p: string) => +p.slice(1);
    const pre = derive(t, new Map());
    const res = new Map(pre.matches.filter(m => m.stage === 'g').map(m => [m.key, { key: m.key, la: rank(m.a!) < rank(m.b!) ? 1 : 0, lb: rank(m.a!) < rank(m.b!) ? 0 : 1, board: null, pa: m.a, pb: m.b } as any]));
    const v = derive(t, res);
    const qf = v.matches.filter(m => m.stage === 'k' && m.r === 0).map(m => [m.a, m.b].sort().join('-'));
    expect(qf.sort()).toEqual(['a1-b4', 'a2-b3', 'a3-b2', 'a4-b1']);
  });
});

describe('Gruppen mit Nachrückern', () => {
  it('12 Spieler, 3 Gruppen, 2 weiter → Viertelfinale mit den 2 besten Dritten, keine Gruppenduelle in Runde 1', () => {
    const ids = Array.from({ length: 12 }, (_, i) => 'p' + (i + 1));   // p1 stärkster
    const t = { id: 't', name: 'T', date: '2026-12-09', entrants: ids, cfg: { fmt: 'grp', groups: 3, adv: 2, bo: { grp: 3, r: 3, qf: 3, sf: 3, f: 3 }, start: 501, dout: true, boards: 1, seed: 'avg' } } as any;
    const rank = (p: string) => +p.slice(1);
    const pre = derive(t, new Map());
    expect(pre.koSize).toBe(8);
    // Stärkerer gewinnt 2:0, gegen den Gruppenletzten 2:1 (damit sich die Dritten unterscheiden)
    const res = new Map(pre.matches.filter(m => m.stage === 'g').map(m => {
      const aw = rank(m.a!) < rank(m.b!);
      return [m.key, { key: m.key, la: aw ? 2 : 0, lb: aw ? 0 : 2, board: null, pa: m.a, pb: m.b } as any];
    }));
    const v = derive(t, res);
    const qf = v.matches.filter(m => m.stage === 'k' && m.r === 0);
    expect(qf).toHaveLength(4);
    expect(qf.every(m => m.a && m.b && !m.bye)).toBe(true);
    expect(v.lucky).toHaveLength(2);
    const gi = new Map(v.groups!.flatMap((G, i) => G.map(p => [p, i] as [string, number])));
    expect(qf.every(m => gi.get(m.a!) !== gi.get(m.b!))).toBe(true);
  });
});

describe('Teilnehmer nachtragen', () => {
  const cfg = (fmt: TourCfg['fmt'], groups = 2): TourCfg => ({ fmt, groups, adv: 2, bo: suggestBo(8), start: 501, dout: true, boards: 2, seed: 'avg' });
  const mk = (fmt: TourCfg['fmt'], n: number, groups = 2): Tournament => ({ id: 't', name: 'T', date: '2026-12-09', cfg: cfg(fmt, groups), entrants: Array.from({ length: n }, (_, i) => 'p' + i), status: 'running' });
  /** Spielt die ersten k bereiten Spiele (a gewinnt) und gibt die Ergebnisse zurück */
  const play = (t: Tournament, res: Map<string, TourResult>, k: number) => {
    for (let i = 0; i < k; i++) { const m = readyMatches(derive(t, res))[0]; if (!m) break; res.set(m.key, { key: m.key, pa: m.a, pb: m.b, la: 3, lb: i % 3, board: null }); }
    return res;
  };
  const decided = (t: Tournament, res: Map<string, TourResult>) => derive(t, res).matches.filter(m => m.win && !m.bye).map(m => `${m.win}>${m.win === m.a ? m.b : m.a} ${m.la}:${m.lb}`.replace(/ (\d):(\d)/, (_, x, y) => ` ${Math.max(+x, +y)}:${Math.min(+x, +y)}`)).sort();

  it('jeder gegen jeden: Ergebnisse bleiben, der Neue spielt gegen alle', () => {
    const t = mk('liga', 5), res = play(t, new Map(), 4);
    const r = withEntrant(t, res, 'neu');
    if ('error' in r) throw new Error(r.error);
    expect(decided(r.t, res)).toEqual(decided(t, res));
    const v = derive(r.t, res);
    expect(v.matches.filter(m => m.a === 'neu' || m.b === 'neu')).toHaveLength(5);
    expect(v.matches).toHaveLength(15);
    // Ergebnis für ein neues Spiel landet unter eigenem Schlüssel und überschreibt nichts
    const m = v.matches.find(x => x.a === 'neu' || x.b === 'neu')!;
    expect(res.has(m.key)).toBe(false);
    res.set(m.key, { key: m.key, pa: m.a, pb: m.b, la: 1, lb: 3, board: null });
    expect(derive(r.t, res).matches.filter(x => x.win && !x.bye)).toHaveLength(5);
  });

  it('Gruppenphase: kommt in eine Gruppe, solange die K.-o.-Runde nicht begonnen hat', () => {
    const t = mk('grp', 9), res = play(t, new Map(), 6);
    const r = withEntrant(t, res, 'neu');
    if ('error' in r) throw new Error(r.error);
    expect(decided(r.t, res)).toEqual(decided(t, res));
    expect(derive(r.t, res).groups!.map(g => g.length).sort()).toEqual([5, 5]);
    // alle Gruppenspiele + erste K.-o.-Ergebnisse → nicht mehr möglich
    const all = play(t, new Map(), 100), v = derive(t, all);
    expect(v.done).toBe(true);
    const half = new Map([...all].filter(([k]) => !k.startsWith('k1') && !k.startsWith('k2')));
    expect('error' in withEntrant(t, half, 'neu')).toBe(true);
  });

  it('K.-o.: nur auf ein Freilos, dessen Spieler noch nicht weitergespielt hat', () => {
    const t = mk('ko', 6), res = new Map<string, TourResult>();
    const r = withEntrant(t, res, 'neu');
    if ('error' in r) throw new Error(r.error);
    expect(derive(r.t, res).matches.filter(m => m.bye)).toHaveLength(1);
    // volles Feld von 8 mit Ergebnis → kein Platz
    const full = mk('ko', 8);
    expect('error' in withEntrant(full, play(full, new Map(), 1), 'neu')).toBe(true);
  });

  it('Doppel braucht einen Partner, doppelte Teilnehmer gehen nicht', () => {
    const t = { ...mk('liga', 4), cfg: { ...cfg('liga'), pairs: { p0: 'q0', p1: 'q1', p2: 'q2', p3: 'q3' } } };
    expect('error' in withEntrant(t, new Map(), 'x')).toBe(true);
    expect('error' in withEntrant(t, new Map(), 'q1', 'x')).toBe(true);
    const r = withEntrant(t, new Map(), 'x', 'y');
    expect('t' in r && r.t.cfg.pairs!.x).toBe('y');
  });
});

import { doubleRange, x01BullDue, x01BullVisit } from './engine';
describe('Ausbullen und Doppelversuche', () => {
  it('nach 51 Darts je Spieler wird ausgebullt, das Leg zählt ohne Checkout', () => {
    const g: Game = { id: 'b', type: 'x01', cfg: { start: 2001, legs: 2, dout: true, bull51: true }, pids: ['a', 'b'], visits: [], startedAt: '', inputMode: 'visit' };
    for (let i = 0; i < 17; i++) { g.visits.push(vt(g, 20)); if (i < 16) g.visits.push(vt(g, 20)); }
    expect(x01BullDue(g)).toBe(false);          // b hat erst 48 Darts
    g.visits.push(vt(g, 20));
    expect(x01BullDue(g)).toBe(true);
    g.visits.push(x01BullVisit(g, 'b'));
    expect(x01State(g).players.b.legs).toBe(1);
    expect(x01BullDue(g)).toBe(false);
    expect(summarize(g).b).toMatchObject({ coH: 0, legsW: 1, hi: 0 });
  });
  it('bietet nur plausible Darts aufs Doppel an', () => {
    expect(doubleRange(40, true, 1)).toEqual([1, 1]);
    expect(doubleRange(40, true, 3)).toEqual([1, 3]);
    expect(doubleRange(100, true, 2)).toEqual([1, 1]);
    expect(doubleRange(100, true, 3)).toEqual([1, 2]);
    expect(doubleRange(170, true, 3)).toEqual([1, 1]);
    expect(doubleRange(81, false)).toEqual([0, 2]);
    expect(doubleRange(32, false)).toEqual([0, 3]);
  });
});

describe('Turnier: zurückziehen und ersetzen', () => {
  const base = () => ({ id: 't', name: 'T', date: '2026-12-10', entrants: ['a', 'b', 'c', 'd'], cfg: { fmt: 'liga', groups: 1, adv: 1, bo: { grp: 3, r: 3, qf: 3, sf: 3, f: 3 }, start: 501, dout: true, boards: 1, seed: 'avg' } }) as any;
  it('alle Spiele eines Zurückgezogenen zählen 0:2, auch gespielte', () => {
    const t = base(), pre = derive(t, new Map());
    const m = pre.matches.find(x => (x.a === 'a' && x.b === 'b') || (x.a === 'b' && x.b === 'a'))!;
    const res = new Map([[m.key, { key: m.key, pa: 'a', pb: 'b', la: 2, lb: 0, board: null } as any]]);
    t.cfg.withdrawn = ['a'];
    const v = derive(t, res);
    const aM = v.matches.filter(x => x.a === 'a' || x.b === 'a');
    expect(aM.every(x => x.wo && x.win !== 'a' && Math.max(x.la!, x.lb!) === 2 && Math.min(x.la!, x.lb!) === 0)).toBe(true);
  });
  it('Ergebnis in umgekehrter Reihenfolge (nach Ausbullen) bleibt gültig', () => {
    const t = base(), pre = derive(t, new Map()), m = pre.matches[0];
    const v = derive(t, new Map([[m.key, { key: m.key, pa: m.b, pb: m.a, la: 2, lb: 1, board: null } as any]]));
    const x = v.matches.find(y => y.key === m.key)!;
    expect(x.win).toBe(m.b); expect(x.la).toBe(1); expect(x.lb).toBe(2);
  });
});

describe('Gruppen von Hand ändern', () => {
  const t0 = () => ({ id: 't', name: 'T', date: '2026-12-10', entrants: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], cfg: { fmt: 'grp', groups: 2, adv: 2, bo: { grp: 3, r: 3, qf: 3, sf: 3, f: 3 }, start: 501, dout: true, boards: 1, seed: 'avg' } }) as any;
  it('tauscht zwei Spieler, gespielte Ergebnisse anderer bleiben gültig', () => {
    const t = t0(), pre = derive(t, new Map());
    const [A, B] = pre.groups!;
    // ein Spiel in Gruppe A zwischen den ersten beiden gespielt
    const m = pre.matches.find(x => x.stage === 'g' && x.g === 0 && x.a === A[0] && x.b === A[1] || x.stage === 'g' && x.g === 0 && x.a === A[1] && x.b === A[0])!;
    const res = new Map([[m.key, { key: m.key, pa: m.a, pb: m.b, la: 2, lb: 0, board: null } as any]]);
    const r = moveInGroups(t, res, A[3], { swap: B[3] });
    expect('cfg' in r).toBe(true);
    const v = derive({ ...t, cfg: (r as any).cfg }, res);
    expect(v.groups![0]).toContain(B[3]); expect(v.groups![1]).toContain(A[3]);
    expect(v.matches.filter(x => x.stage === 'g' && x.win)).toHaveLength(1);
    // wer schon gespielt hat, darf nicht mehr wechseln
    expect('error' in moveInGroups(t, res, A[0], { group: 1 })).toBe(true);
  });
  it('verschiebt in eine andere Gruppe', () => {
    const t = t0(), pre = derive(t, new Map()), p = pre.groups![0][2];
    const r = moveInGroups(t, new Map(), p, { group: 1 }) as any;
    const v = derive({ ...t, cfg: r.cfg }, new Map());
    expect(v.groups![0]).toHaveLength(3); expect(v.groups![1]).toHaveLength(5);
  });
});
