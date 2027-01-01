/**
 * Spiellogik. Der Spielstand wird immer aus den gespeicherten Aufnahmen neu berechnet
 * (Replay). Rückgängig = letzte Aufnahme entfernen; es gibt keinen versteckten Zustand.
 */
import { isBot } from './bot';
import { checkoutRoute, onDouble } from './checkout';
import { parseDart, validVisitScore } from './darts';
import type {
  AtcCfg, AtcSummary, AtwSummary, BobSummary, C80Cfg, C80Summary, CoCfg, CoSummary, CriCfg, CriSummary, Dart, Game, HsCfg, HsSummary, Summary, Visit, X01Cfg, X01Summary, WuCfg, WuHits, WuSummary } from './types';

export const AT = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];
export const CT = [20, 19, 18, 17, 16, 15, 25];

const nextSeq = (g: Game) => (g.visits.length ? g.visits[g.visits.length - 1].seq + 1 : 0);

// ======================================================================= X01

export interface X01Player { rest: number; legs: number; legDarts: number; legVisits: number; last: number | 'Bust' | null }
export interface X01State { players: Record<string, X01Player>; leg: number; turn: number; winner: string | null }

export function x01State(g: Game): X01State {
  const c = g.cfg as X01Cfg;
  const players: Record<string, X01Player> = {};
  const reset = () => g.pids.forEach(p => (players[p] = { rest: c.start, legs: players[p]?.legs ?? 0, legDarts: 0, legVisits: 0, last: null }));
  reset();
  let leg = 0, turn = 0, winner: string | null = null;
  for (const v of g.visits) {
    const P = players[v.playerId];
    P.legDarts += v.dartsThrown; P.legVisits++;
    P.last = v.bust ? 'Bust' : v.score;
    if (v.finish) {
      P.legs++;
      if (P.legs >= c.legs) { winner = v.playerId; P.rest = 0; break; }
      leg++; reset(); turn = leg % g.pids.length; continue;
    }
    if (!v.bust) P.rest -= v.score;
    turn = (g.pids.indexOf(v.playerId) + 1) % g.pids.length;
  }
  return { players, leg, turn, winner };
}

/** Ausbullen-Visit: Leg gewonnen ohne Check (0 Darts, 0 Punkte) */
export const isBullOff = (v: Visit) => v.finish && v.dartsThrown === 0;

/** 51-Darts-Regel: alle Spieler haben im laufenden Leg mindestens 51 Darts geworfen, die Runde ist komplett */
export function x01BullDue(g: Game): boolean {
  const c = g.cfg as X01Cfg;
  if (g.type !== 'x01' || !c.bull51) return false;
  const s = x01State(g);
  if (s.winner) return false;
  const P = g.pids.map(p => s.players[p]);
  return P.every(x => x.legDarts >= 51) && P.every(x => x.legVisits === P[0].legVisits);
}
export function x01BullVisit(g: Game, winner: string): Visit {
  const s = x01State(g);
  return { seq: nextSeq(g), playerId: winner, leg: s.leg, score: 0, dartsThrown: 0, doubleDarts: 0, bust: false, finish: true, restBefore: s.players[winner].rest };
}

/**
 * Plausible Anzahl Darts aufs Doppel. Wer z. B. von 100 checkt, braucht erst einen Dart auf die 60,
 * kann also höchstens (benutzte Darts − kürzester Weg + 1) aufs Doppel geworfen haben; bei Rest 40
 * und einem Dart ist es genau einer. Ohne Check: 3 − (Darts bis zum Doppel).
 */
/** doubleDarts = -1: bei Eingabe als Aufnahme nicht erfasst (keine Nachfrage) */
export const DD_UNKNOWN = -1;

export function doubleRange(rest: number, finish: boolean, used = 3): [number, number] {
  const r = checkoutRoute(rest), min = r ? r.length : 4;
  if (finish) return [1, Math.max(1, used - min + 1)];
  return [0, Math.max(0, 3 - (min - 1))];
}

/** Wer ist bei X01 oder 121/170 dran, mit welchem Rest? (gemeinsame Eingabelogik) */
export const isCo = (g: Game) => g.type === 'c121' || g.type === 'c170';
export function x01Cur(g: Game): { pid: string; rest: number; leg: number; dout: boolean; target?: number } {
  if (isCo(g)) { const s = coState(g), pid = g.pids[s.turn], P = s.players[pid]; return { pid, rest: P.rest, leg: P.att, dout: true, target: P.target }; }
  if (g.type === 'c80') { const s = c80State(g), pid = g.pids[s.turn], P = s.players[pid]; return { pid, rest: P.target ?? 0, leg: P.idx, dout: true, target: P.target ?? undefined }; }
  const s = x01State(g), pid = g.pids[s.turn];
  return { pid, rest: s.players[pid].rest, leg: s.leg, dout: (g.cfg as X01Cfg).dout };
}

/**
 * Darts der laufenden Aufnahme, die schon vom Rest abgezogen angezeigt werden. Bei X01 und 121/170 mit „Aufnahme gesamt“ keine:
 * Der Rest ändert sich erst mit der gebuchten Aufnahme, auch wenn das Board jeden Dart einzeln meldet.
 * Turniere und der Wurf des Computers bleiben davon unberührt.
 */
export const liveDarts = (g: Game): Dart[] =>
  (g.type === 'x01' || isCo(g)) && g.inputMode === 'visit' && !g.tournament && !isBot(currentPlayer(g)) ? [] : g.buf ?? [];

/** 3-Dart-Average je Spieler und Leg (Index = Leg), überworfene Aufnahmen zählen mit 0 Punkten */
export function x01LegAvgs(g: Game): Record<string, number[]> {
  const acc: Record<string, { p: number; d: number }[]> = Object.fromEntries(g.pids.map(p => [p, []]));
  for (const v of g.visits) {
    const L = (acc[v.playerId][v.leg] ??= { p: 0, d: 0 });
    L.p += v.score; L.d += v.dartsThrown;
  }
  return Object.fromEntries(g.pids.map(p => [p, Array.from(acc[p], L => (L && L.d ? (L.p / L.d) * 3 : NaN))]));
}

export type X01Check =
  | { kind: 'invalid'; message: string }
  | { kind: 'normal' | 'bust'; askDouble: boolean }
  | { kind: 'finish'; minDarts: number; askDouble: boolean };

/** Prüft eine als Summe eingegebene Aufnahme, bevor nachgefragt wird. */
export function x01CheckTotal(g: Game, score: number): X01Check {
  const cur = x01Cur(g), c = { dout: cur.dout }, r = cur.rest;
  if (!validVisitScore(score)) return { kind: 'invalid', message: `${score} ist mit drei Darts nicht möglich` };
  const nr = r - score;
  if (nr === 0 && (!c.dout || checkoutRoute(r)))
    return { kind: 'finish', minDarts: c.dout ? checkoutRoute(r)!.length : score > 120 ? 3 : score > 60 ? 2 : 1, askDouble: c.dout };
  const bust = nr < 0 || (c.dout && (nr === 1 || nr === 0));
  // Doppelversuche sind möglich, wenn der Rest zu Beginn checkbar war und man im Lauf der Aufnahme
  // in den Doppelbereich kam (z. B. 81: T15, dann D18 verfehlt). Nur dann wird nachgefragt.
  const reach = onDouble(r) || (!!checkoutRoute(r) && (bust || nr <= 50));
  return { kind: bust ? 'bust' : 'normal', askDouble: c.dout && reach };
}

/** Aufnahme aus Summe. dartsUsed/doubleDarts stammen aus den Rückfragen. */
export function x01VisitFromTotal(g: Game, score: number, dartsUsed = 3, doubleDarts = 0): Visit {
  const chk = x01CheckTotal(g, score);
  if (chk.kind === 'invalid') throw new Error(chk.message);
  const { pid, rest: r, leg, target } = x01Cur(g);
  const fin = chk.kind === 'finish', bust = chk.kind === 'bust';
  return {
    seq: nextSeq(g), playerId: pid, leg, score: bust ? 0 : score,
    dartsThrown: fin ? dartsUsed : 3, doubleDarts, bust, finish: fin, restBefore: r, target,
  };
}

export interface X01DartsEval { sum: number; rest: number; state: 'open' | 'bust' | 'finish'; doubleDarts: number; used: number }

/** Wertet Einzeldarts der laufenden Aufnahme aus. */
export function x01EvalDarts(g: Game, darts: Dart[]): X01DartsEval {
  const cur = x01Cur(g), c = { dout: cur.dout };
  let r = cur.rest, sum = 0, dd = 0, used = 0;
  for (const d of darts) {
    const p = parseDart(d);
    if (c.dout && onDouble(r)) dd++;
    r -= p.v; sum += p.v; used++;
    if (r === 0 && (!c.dout || p.m === 2)) return { sum, rest: 0, state: 'finish', doubleDarts: dd, used };
    if (r < 0 || (c.dout && r <= 1)) return { sum, rest: r, state: 'bust', doubleDarts: dd, used };
  }
  return { sum, rest: r, state: 'open', doubleDarts: dd, used };
}

/** Aufnahme aus Einzeldarts; null, solange die Aufnahme noch offen ist. */
export function x01VisitFromDarts(g: Game, darts: Dart[]): Visit | null {
  const e = x01EvalDarts(g, darts);
  if (e.state === 'open' && darts.length < 3) return null;
  const { pid, rest, leg, target } = x01Cur(g);
  return {
    seq: nextSeq(g), playerId: pid, leg, score: e.state === 'bust' ? 0 : e.sum, darts: [...darts],
    dartsThrown: e.state === 'finish' ? e.used : 3, doubleDarts: e.doubleDarts,
    bust: e.state === 'bust', finish: e.state === 'finish', restBefore: rest, target,
  };
}

function x01Summary(g: Game): Record<string, X01Summary> {
  const out: Record<string, X01Summary> = {};
  g.pids.forEach(p => (out[p] = { pts: 0, darts: 0, f9p: 0, f9d: 0, n60: 0, n80: 0, n100: 0, n140: 0, n180: 0, coH: 0, coD: 0, hi: 0, best: 0, legsW: 0, legsP: 0 }));
  const legVisits = new Map<string, number>(), legDarts = new Map<string, number>(), legsSeen = new Set<string>();
  const ddUnknown = new Set(g.visits.filter(v => v.doubleDarts < 0).map(v => v.playerId));
  for (const v of g.visits) {
    const s = out[v.playerId], k = v.playerId + ':' + v.leg;
    const n = legVisits.get(k) ?? 0;
    legsSeen.add(k);
    s.pts += v.score; s.darts += v.dartsThrown; s.coD += Math.max(0, v.doubleDarts);
    if (n < 3) { s.f9p += v.score; s.f9d += v.dartsThrown; }
    if (v.score === 180) s.n180++; else if (v.score >= 140) s.n140++; else if (v.score >= 100) s.n100++;
    else if (v.score >= 80) s.n80!++; else if (v.score >= 60) s.n60!++;
    legVisits.set(k, n + 1);
    legDarts.set(k, (legDarts.get(k) ?? 0) + v.dartsThrown);
    if (v.finish && v.dartsThrown === 0) { s.legsW++; continue; }   // Leg durch Ausbullen gewonnen
    if (v.finish) {
      s.coH++; s.legsW++;
      s.hi = Math.max(s.hi, v.restBefore ?? 0);
      const ld = legDarts.get(k)!;
      s.best = s.best ? Math.min(s.best, ld) : ld;
    }
  }
  legsSeen.forEach(k => out[k.slice(0, k.lastIndexOf(':'))].legsP++);
  // Checkout-Quote nur, wenn alle Doppelversuche des Spielers bekannt sind
  for (const p of ddUnknown) { out[p].coH = 0; out[p].coD = 0; }
  return out;
}

// ======================================================================= Cricket

export interface CriPlayer { m: Record<number, number>; pts: number; rounds: number; marks: number }
export interface CriState { players: Record<string, CriPlayer>; turn: number; winner: string | null }

function criApply(g: Game, st: Record<string, CriPlayer>, pid: string, darts: Dart[]) {
  const P = st[pid];
  for (const d of darts) {
    const { n, m } = parseDart(d);
    if (!m || !CT.includes(n)) continue;
    P.marks += m;
    const need = Math.max(0, 3 - P.m[n]), extra = m - Math.min(m, need);
    P.m[n] = Math.min(3, P.m[n] + m);
    if (extra > 0 && g.pids.some(q => q !== pid && st[q].m[n] < 3)) P.pts += extra * n;
  }
  P.rounds++;
}

export function criState(g: Game): CriState {
  const c = g.cfg as CriCfg;
  const players: Record<string, CriPlayer> = {};
  g.pids.forEach(p => (players[p] = { m: Object.fromEntries(CT.map(t => [t, 0])), pts: 0, rounds: 0, marks: 0 }));
  let turn = 0, winner: string | null = null;
  for (const v of g.visits) {
    criApply(g, players, v.playerId, v.darts ?? []);
    const P = players[v.playerId];
    if (CT.every(t => P.m[t] >= 3) && g.pids.every(q => players[q].pts <= P.pts)) { winner = v.playerId; break; }
    if (g.pids.every(q => players[q].rounds >= c.rounds)) {
      winner = [...g.pids].sort((a, b) => players[b].pts - players[a].pts || players[b].marks - players[a].marks)[0];
      break;
    }
    turn = (g.pids.indexOf(v.playerId) + 1) % g.pids.length;
  }
  return { players, turn, winner };
}

export function criVisit(g: Game, darts: Dart[]): Visit {
  const s = criState(g), pid = g.pids[s.turn];
  const marks = darts.reduce((a, d) => { const p = parseDart(d); return a + (p.m && CT.includes(p.n) ? p.m : 0); }, 0);
  return { seq: nextSeq(g), playerId: pid, leg: 0, score: marks, darts: [...darts], dartsThrown: 3, doubleDarts: 0, bust: false, finish: false };
}

// ======================================================================= Around the Clock / Bob's 27

/** Nötige Treffer je Feld */
export const hitNeed = (g: Game) => (g.type === 'atc' ? (g.cfg as AtcCfg).hits ?? 1 : 1);
/** Nur die Einfach-Felder zählen, Doppel und Triple nicht */
export const singleOnly = (g: Game) => g.type === 'atc' && (g.cfg as AtcCfg).v === 'E';
const hitTotal = (g: Game) => AT.length * hitNeed(g);

export interface HitPlayer { i: number; score: number; hits: number; darts: number; done: boolean; out: boolean }
export interface HitState { players: Record<string, HitPlayer>; turn: number; winner: string | null; over: boolean }

export function hitState(g: Game): HitState {
  const players: Record<string, HitPlayer> = {};
  g.pids.forEach(p => (players[p] = { i: 0, score: 27, hits: 0, darts: 0, done: false, out: false }));
  const fin = (p: string) => players[p].done || players[p].out;
  let turn = 0;
  for (const v of g.visits) {
    const P = players[v.playerId];
    P.darts += v.dartsThrown;
    if (g.type === 'atc') {
      P.hits += Math.min(v.score, hitTotal(g) - P.hits);
      P.i = Math.floor(P.hits / hitNeed(g));
      if (P.i >= AT.length) P.done = true;
    } else {
      const val = AT[P.i] === 25 ? 50 : AT[P.i] * 2;
      P.hits += v.score; P.score += v.score ? v.score * val : -val; P.i++;
      if (P.score <= 0) P.out = true; else if (P.i >= AT.length) P.done = true;
    }
    const at = g.pids.indexOf(v.playerId);
    for (let k = 1; k <= g.pids.length; k++) {
      const j = (at + k) % g.pids.length;
      if (!fin(g.pids[j])) { turn = j; break; }
    }
  }
  const over = g.pids.every(fin);
  let winner: string | null = null;
  if (over) {
    winner = g.type === 'atc'
      ? [...g.pids].sort((a, b) => players[a].darts - players[b].darts)[0]
      : [...g.pids].sort((a, b) => Math.max(0, players[b].score) - Math.max(0, players[a].score))[0];
  }
  return { players, turn, winner, over };
}

/** Stand des Werfers nach n weiteren Treffern: Zielfeld, Treffer auf diesem Feld, alles geschafft? */
export function atcAt(g: Game, n = 0): { i: number; got: number; done: boolean } {
  const need = hitNeed(g), hits = hitState(g).players[currentPlayer(g)].hits + n, done = hits >= hitTotal(g);
  return done ? { i: AT.length - 1, got: need, done } : { i: Math.floor(hits / need), got: hits % need, done };
}

/** Zielfeld als Dart-Notation, z. B. 'D5' oder 'S25' */
export function hitTargetDart(g: Game, idx: number): Dart {
  const n = AT[idx];
  if (g.type === 'bob') return 'D' + n;
  const v = (g.cfg as AtcCfg).v;
  if (v === 'S' || v === 'E') return 'S' + n;
  return n === 25 ? 'D25' : v + n;
}

/** Treffer als Zahl (Summeneingabe) oder als Einzeldarts ('D5' = Treffer, 'M' = daneben). */
export function hitVisit(g: Game, input: number | Dart[]): Visit {
  const s = hitState(g), pid = g.pids[s.turn], P = s.players[pid];
  const darts = Array.isArray(input) ? input : undefined;
  let hits = Array.isArray(input) ? input.filter(d => d !== 'M').length : input;
  let thrown = 3;
  if (g.type === 'atc') {
    const left = hitTotal(g) - P.hits;
    hits = Math.min(hits, left);
    if (darts && hits === left) { let c = 0; thrown = darts.findIndex(d => d !== 'M' && ++c === left) + 1; }
  }
  return { seq: nextSeq(g), playerId: pid, leg: 0, score: hits, darts, dartsThrown: thrown, doubleDarts: 0, bust: false, finish: false, target: P.i };
}

/** Around the Clock: Darts und Treffer je Zahl; undefined, wenn die Reihenfolge der Darts in einer Aufnahme nicht bekannt ist */
export function atcPer(g: Game, pid: string): [number, number, number][] | undefined {
  const need = hitNeed(g), out: [number, number, number][] = [];
  let hits = 0;
  for (const v of g.visits) {
    if (v.playerId !== pid) continue;
    if (!v.darts && v.score > 0 && v.score < v.dartsThrown) return undefined;
    for (let k = 0; k < v.dartsThrown && hits < hitTotal(g); k++) {
      const i = Math.floor(hits / need), hit = v.darts ? !!v.darts[k] && v.darts[k] !== 'M' : v.score > 0;
      const row = (out[i] ??= [AT[i], 0, 0]);
      row[1]++;
      if (hit) { row[2]++; hits++; }
    }
  }
  return out;
}

// ======================================================================= Around the World

export interface AtwPlayer { pts: number; rounds: number; darts: number }
export interface AtwState { players: Record<string, AtwPlayer>; turn: number; over: boolean; winner: string | null }

/** Je Runde eine Aufnahme auf ein Feld (1–20, dann Bull), unabhängig von Treffern. */
export const atwState = (g: Game): AtwState => roundState(g, AT.length);

/** Feste Rundenzahl, Punkte werden addiert. Meiste Punkte gewinnt, bei Gleichstand niemand. */
function roundState(g: Game, rounds: number): AtwState {
  const players: Record<string, AtwPlayer> = {};
  g.pids.forEach(p => (players[p] = { pts: 0, rounds: 0, darts: 0 }));
  for (const v of g.visits) { const P = players[v.playerId]; P.pts += v.score; P.rounds++; P.darts += v.dartsThrown; }
  const over = g.pids.every(p => players[p].rounds >= rounds);
  const turn = over ? 0 : g.pids.reduce((b, p, i) => (players[p].rounds < players[g.pids[b]].rounds ? i : b), 0);
  const max = Math.max(...g.pids.map(p => players[p].pts)), best = g.pids.filter(p => players[p].pts === max);
  return { players, turn, over, winner: over && best.length === 1 ? best[0] : null };
}

/** Punkte der Darts auf das Feld der Runde idx: Single 1, Doppel 2, Triple 3 (Bull 1, Bullseye 2) */
export const atwPoints = (idx: number, darts: Dart[]) => darts.reduce((a, d) => { const p = parseDart(d); return a + (p.n === AT[idx] ? p.m : 0); }, 0);

/** Aufnahme aus Punkten oder Einzeldarts */
export function atwVisit(g: Game, input: number | Dart[]): Visit {
  const s = atwState(g), pid = g.pids[s.turn], i = s.players[pid].rounds, max = AT[i] === 25 ? 6 : 9;
  const score = Array.isArray(input) ? atwPoints(i, input) : input;
  if (!Number.isInteger(score) || score < 0 || score > max) throw new Error(`${score} Punkte sind hier nicht möglich`);
  return { seq: nextSeq(g), playerId: pid, leg: 0, score, darts: Array.isArray(input) ? [...input] : undefined, dartsThrown: 3, doubleDarts: 0, bust: false, finish: false, target: i };
}

/**
 * Am 25.12.2026 hieß „Around the World“ für kurze Zeit ein Spiel mit 1–5 Treffern je Feld. Das ist jetzt Around the Clock
 * mit Trefferzahl; auf dem Gerät noch laufende Spiele dieser Art laufen dort weiter (die Datenbank macht es für gespeicherte ebenso).
 */
export function upgradeGame(g: Game): Game {
  return g.type === 'atw' && 'hits' in g.cfg ? { ...g, type: 'atc' } : g;
}

// ======================================================================= Warmup

export const wuState = (g: Game): AtwState => roundState(g, (g.cfg as WuCfg).rounds);

/**
 * Ziel des nächsten Darts: der 1. geht aufs Bull. Trifft er 25 oder Bull, gehen auch die anderen beiden dorthin, sonst der
 * 2. ins Triple und der 3. ins Doppel der getroffenen Zahl. null = Runde vorbei (drei Darts, oder der 1. traf kein Feld)
 */
export function wuTarget(darts: Dart[]): Dart | null {
  if (!darts.length) return 'S25';
  const { n } = parseDart(darts[0]);
  if (!n || darts.length >= 3) return null;
  return n === 25 ? 'S25' : (darts.length === 1 ? 'T' : 'D') + n;
}

/** Treffer einer Runde: Darts in 25 und Bull (nur wenn der 1. Dart die Mitte traf), sonst Triple und Doppel der getroffenen Zahl */
export function wuHits(darts: Dart[]): WuHits {
  const n = darts.length ? parseDart(darts[0]).n : 0, c = (d: Dart) => darts.filter(x => x === d).length;
  if (n === 25) return { s25: c('S25'), bull: c('D25'), t: 0, d: 0 };
  return { s25: 0, bull: 0, t: Number(n > 0 && darts[1] === 'T' + n), d: Number(n > 0 && darts[2] === 'D' + n) };
}

/** 25 = 1 und Bull = 3 je Dart; Triple oder Doppel allein 1, beide zusammen je 2 */
export const wuPoints = (h: WuHits) => h.s25 + 3 * h.bull + (h.t && h.d ? 4 : h.t + h.d);

/** Treffer als Zahl für Visit.target, damit sie auch ohne Einzeldarts gespeichert sind: 25 + 4 × Bull + 16 × Triple + 32 × Doppel */
const wuPack = (h: WuHits) => h.s25 + 4 * h.bull + 16 * h.t + 32 * h.d;
export const wuUnpack = (x = 0): WuHits => ({ s25: x & 3, bull: (x >> 2) & 3, t: (x >> 4) & 1, d: (x >> 5) & 1 });

/** Runde aus der Zahl der Treffer oder aus Einzeldarts; trifft der 1. Dart kein Feld, ist sie damit zu Ende */
export function wuVisit(g: Game, input: WuHits | Dart[]): Visit {
  const darts = Array.isArray(input) ? (input[0] === 'M' ? ['M'] : [...input]) : undefined;
  const h = Array.isArray(input) ? wuHits(input) : input, mid = h.s25 + h.bull;
  if (Object.values(h).some(x => !Number.isInteger(x) || x < 0) || mid > 3 || h.t > 1 || h.d > 1 || (mid && h.t + h.d)) throw new Error('Diese Treffer sind in einer Runde nicht möglich');
  return { seq: nextSeq(g), playerId: currentPlayer(g), leg: 0, score: wuPoints(h), darts, dartsThrown: darts?.length ?? 3, doubleDarts: 0, bust: false, finish: false, target: wuPack(h) };
}

// ======================================================================= Highscore

export interface HsPlayer { pts: number; rounds: number; darts: number; last: number | null; hi: number }
export interface HsState { players: Record<string, HsPlayer>; turn: number; round: number; over: boolean; winner: string | null }

export function hsState(g: Game): HsState {
  const R = (g.cfg as HsCfg).rounds, players: Record<string, HsPlayer> = {};
  g.pids.forEach(p => (players[p] = { pts: 0, rounds: 0, darts: 0, last: null, hi: 0 }));
  for (const v of g.visits) {
    const P = players[v.playerId];
    P.pts += v.score; P.rounds++; P.darts += v.dartsThrown; P.last = v.score; P.hi = Math.max(P.hi, v.score);
  }
  const over = g.pids.every(p => players[p].rounds >= R);
  // Reihum: wer die wenigsten Runden hat, ist dran (bei Gleichstand der erste in der Reihenfolge)
  const turn = over ? 0 : g.pids.reduce((b, p, i) => (players[p].rounds < players[g.pids[b]].rounds ? i : b), 0);
  const winner = over ? g.pids.reduce((b, p) => (players[p].pts > players[b].pts ? p : b), g.pids[0]) : null;
  return { players, turn, round: Math.min(R, players[g.pids[turn]].rounds + 1), over, winner };
}

/** Highscore-Aufnahme aus Summe oder Einzeldarts */
export function hsVisit(g: Game, input: number | Dart[]): Visit {
  const s = hsState(g), pid = g.pids[s.turn];
  const darts = Array.isArray(input) ? [...input] : undefined;
  const score = darts ? darts.reduce((a, d) => a + parseDart(d).v, 0) : input as number;
  if (!validVisitScore(score)) throw new Error(`${score} ist mit drei Darts nicht möglich`);
  return { seq: nextSeq(g), playerId: pid, leg: 0, score, darts, dartsThrown: 3, doubleDarts: 0, bust: false, finish: false, target: s.round };
}

// ======================================================================= Checkout-Training 121 / 170

export interface CoPlayer {
  base: number; target: number; rest: number; att: number; vis: number; attDarts: number;
  checks: number; darts: number; cDarts: number; best: number; coD: number; last: 'check' | 'miss' | null;
}
export interface CoState { players: Record<string, CoPlayer>; turn: number; over: boolean; winner: string | null }

/**
 * 121: 9 Darts (3 Aufnahmen) pro Versuch. Geschafft → Ziel +1, sonst zurück auf die Basis.
 *      Mit Safehouse wird ein Check mit höchstens 3 Darts zur neuen Basis.
 * 170: jeder Versuch startet bei 170, gezählt werden die Checks.
 */
export function coState(g: Game): CoState {
  const c = g.cfg as CoCfg, start = g.type === 'c121' ? 121 : 170, players: Record<string, CoPlayer> = {};
  g.pids.forEach(p => (players[p] = { base: start, target: start, rest: start, att: 0, vis: 0, attDarts: 0, checks: 0, darts: 0, cDarts: 0, best: 0, coD: 0, last: null }));
  const done = (p: string) => players[p].att >= c.attempts;
  let turn = 0;
  for (const v of g.visits) {
    const P = players[v.playerId];
    P.vis++; P.darts += v.dartsThrown; P.attDarts += v.dartsThrown; P.coD += Math.max(0, v.doubleDarts);
    if (!v.bust) P.rest -= v.score;
    if (v.finish || P.vis >= 3) {
      if (v.finish) {
        P.checks++; P.cDarts += P.attDarts; P.best = Math.max(P.best, P.target); P.last = 'check';
        if (g.type === 'c121') {
          if (c.safe && P.attDarts <= 3) P.base = P.target;
          P.target = Math.min(170, P.target + 1);
        }
      } else {
        P.last = 'miss';
        if (g.type === 'c121') P.target = P.base;
      }
      P.att++; P.vis = 0; P.attDarts = 0; P.rest = P.target;
    }
    const at = g.pids.indexOf(v.playerId);
    for (let k = 1; k <= g.pids.length; k++) { const j = (at + k) % g.pids.length; if (!done(g.pids[j])) { turn = j; break; } }
  }
  const over = g.pids.every(done);
  const key = (p: string) => (g.type === 'c121' ? players[p].best * 1000 : players[p].checks * 1000) - players[p].cDarts / Math.max(1, players[p].checks);
  const winner = over ? g.pids.reduce((b, p) => (key(p) > key(b) ? p : b), g.pids[0]) : null;
  return { players, turn, over, winner };
}

// ======================================================================= Check80

export interface C80Player { idx: number; target: number | null; tries: number; visits: number; darts: number; first: number; coD: number; done: boolean; per: [number, number, 0 | 1][] }
export interface C80State { players: Record<string, C80Player>; turn: number; over: boolean; winner: string | null }

/**
 * Jede Aufnahme ist ein Versuch, die aktuelle Zahl auszumachen (Double Out). Nicht geschafft: Zahl bleibt.
 * Wer zuerst alle Zahlen checkt, gewinnt. Die Runde wird zu Ende gespielt, damit alle gleich viele Aufnahmen haben;
 * schaffen es mehrere in derselben Runde, entscheiden die wenigeren Darts.
 */
export function c80State(g: Game): C80State {
  const T = (g.cfg as C80Cfg).targets, players: Record<string, C80Player> = {};
  g.pids.forEach(p => (players[p] = { idx: 0, target: T[0] ?? null, tries: 0, visits: 0, darts: 0, first: 0, coD: 0, done: !T.length, per: [] }));
  for (const v of g.visits) {
    const P = players[v.playerId];
    P.visits++; P.darts += v.dartsThrown; P.coD += Math.max(0, v.doubleDarts); P.tries++;
    if (v.finish) {
      if (P.tries === 1) P.first++;
      P.per.push([P.target!, P.tries, 1]);
      P.idx++; P.tries = 0; P.target = T[P.idx] ?? null; P.done = P.idx >= T.length;
    }
  }
  const fin = g.pids.filter(p => players[p].done), cap = fin.length ? Math.min(...fin.map(p => players[p].visits)) : Infinity;
  const open = g.pids.filter(p => !players[p].done && players[p].visits < cap);
  const over = fin.length > 0 && open.length === 0;
  const turn = open.length ? g.pids.indexOf(open.reduce((b, p) => (players[p].visits < players[b].visits ? p : b), open[0])) : 0;
  const winner = over ? fin.reduce((b, p) => (players[p].visits < players[b].visits || (players[p].visits === players[b].visits && players[p].darts < players[b].darts) ? p : b), fin[0]) : null;
  return { players, turn, over, winner };
}

/**
 * Check80-Aufnahme ohne Punkteeingabe: gecheckt mit 1–3 Darts oder nicht gecheckt (darts = 0).
 * Darts aufs Doppel sind dabei nicht bekannt (DD_UNKNOWN).
 */
export function c80Visit(g: Game, darts: 0 | 1 | 2 | 3): Visit {
  const { pid, rest, leg, target } = x01Cur(g), fin = darts > 0;
  return { seq: nextSeq(g), playerId: pid, leg, score: fin ? rest : 0, dartsThrown: fin ? darts : 3, doubleDarts: DD_UNKNOWN, bust: false, finish: fin, restBefore: rest, target };
}

/** Versuche je Zahl inkl. der zuletzt offenen Zahl (falls schon versucht) */
export function c80Per(P: C80Player): [number, number, 0 | 1][] {
  return P.done || !P.tries || P.target === null ? P.per : [...P.per, [P.target, P.tries, 0]];
}

// ======================================================================= Allgemein

export function currentPlayer(g: Game): string {
  if (g.type === 'x01') return g.pids[x01State(g).turn];
  if (g.type === 'cri') return g.pids[criState(g).turn];
  if (g.type === 'hs') return g.pids[hsState(g).turn];
  if (g.type === 'atw') return g.pids[atwState(g).turn];
  if (g.type === 'wu') return g.pids[wuState(g).turn];
  if (isCo(g)) return g.pids[coState(g).turn];
  if (g.type === 'c80') return g.pids[c80State(g).turn];
  return g.pids[hitState(g).turn];
}

export function winnerOf(g: Game): string | null {
  if (g.type === 'x01') return x01State(g).winner;
  if (g.type === 'cri') return criState(g).winner;
  if (g.type === 'hs') return hsState(g).winner;
  if (g.type === 'atw') return atwState(g).winner;
  if (g.type === 'wu') return wuState(g).winner;
  if (isCo(g)) return coState(g).winner;
  if (g.type === 'c80') return c80State(g).winner;
  return hitState(g).winner;
}

/** Ist das Spiel zu Ende? (Highscore & Co. können auch ohne Sieger enden) */
export function isOver(g: Game): boolean {
  if (g.type === 'x01' || g.type === 'cri') return !!winnerOf(g);
  if (g.type === 'hs') return hsState(g).over;
  if (g.type === 'atw') return atwState(g).over;
  if (g.type === 'wu') return wuState(g).over;
  if (isCo(g)) return coState(g).over;
  if (g.type === 'c80') return c80State(g).over;
  return hitState(g).over;
}

export function summarize(g: Game): Record<string, Summary> {
  if (g.type === 'x01') return x01Summary(g);
  if (g.type === 'cri') {
    const s = criState(g);
    return Object.fromEntries(g.pids.map(p => [p, { marks: s.players[p].marks, rounds: s.players[p].rounds, pts: s.players[p].pts } satisfies CriSummary]));
  }
  if (g.type === 'c80') {
    const s = c80State(g), n = (g.cfg as C80Cfg).targets.length;
    return Object.fromEntries(g.pids.map(p => { const P = s.players[p]; return [p, { n: P.idx, total: n, visits: P.visits, darts: P.darts, first: P.first, coD: P.coD, per: c80Per(P) } satisfies C80Summary]; }));
  }
  if (isCo(g)) {
    const s = coState(g);
    return Object.fromEntries(g.pids.map(p => {
      const P = s.players[p];
      return [p, { att: P.att, checks: P.checks, darts: P.darts, cDarts: P.cDarts, best: P.best, coD: P.coD, top: P.target } satisfies CoSummary];
    }));
  }
  if (g.type === 'hs') {
    const s = hsState(g);
    return Object.fromEntries(g.pids.map(p => {
      const vs = g.visits.filter(v => v.playerId === p), P = s.players[p];
      const n = (min: number, max: number) => vs.filter(v => v.score >= min && v.score < max).length;
      return [p, { pts: P.pts, darts: P.darts, rounds: P.rounds, hi: P.hi, n60: n(60, 80), n80: n(80, 100), n100: n(100, 140), n140: n(140, 180), n180: n(180, 181) } satisfies HsSummary];
    }));
  }
  if (g.type === 'atw') {
    const s = atwState(g);
    return Object.fromEntries(g.pids.map(p => [p, { ...s.players[p], per: g.visits.filter(v => v.playerId === p).map((v, i): [number, number] => [AT[i], v.score]) } satisfies AtwSummary]));
  }
  if (g.type === 'wu') {
    const s = wuState(g);
    return Object.fromEntries(g.pids.map(p => {
      const hs = g.visits.filter(v => v.playerId === p).map(v => wuUnpack(v.target)), n = (k: keyof WuHits) => hs.reduce((a, h) => a + h[k], 0);
      return [p, { ...s.players[p], n25: n('s25'), nBull: n('bull'), nT: n('t'), nD: n('d') } satisfies WuSummary];
    }));
  }
  const s = hitState(g);
  if (g.type === 'atc') return Object.fromEntries(g.pids.map(p => [p, { hits: s.players[p].hits, darts: s.players[p].darts, fin: s.players[p].done ? 1 : 0, need: hitNeed(g), v: (g.cfg as AtcCfg).v, per: atcPer(g, p) } satisfies AtcSummary]));
  return Object.fromEntries(g.pids.map(p => [p, { score: Math.max(0, s.players[p].score), hits: s.players[p].hits, darts: s.players[p].darts, out: s.players[p].out ? 1 : 0 } satisfies BobSummary]));
}

/** Legs je Spieler, z. B. für Turnierergebnisse */
export const legsOf = (g: Game) => x01State(g).players;

/** Hat der Spieler im Spiel überhaupt geworfen? */
export const threw = (g: Game, pid: string) => g.visits.some(v => v.playerId === pid);
