import { isBot } from './bot';
import { checkoutRoute } from './checkout';
import {
  DD_UNKNOWN, atcAt, c80Visit, currentPlayer, doubleRange, hitState, hitTargetDart, hitVisit, isBullOff, isCo, isOver,
  x01BullDue, x01BullVisit, x01CheckTotal, x01Cur, x01EvalDarts, x01VisitFromDarts, x01VisitFromTotal,
} from './engine';
import type { Dart, Game, Visit } from './types';

/**
 * Eine frühere Aufnahme ersetzen. Die späteren Aufnahmen bleiben und werden auf den neuen Stand umgerechnet.
 * Sobald eine davon nicht mehr zum Spielverlauf passt (z. B. ein Check, der keiner mehr ist), fallen sie und alle danach weg.
 */
export interface Correction {
  visits: Visit[];
  /** Anzahl weggefallener Aufnahmen am Ende */
  cut: number;
  /** durch die Korrektur neu überworfen */
  bust: number;
  /** bleiben überworfen, weil ihre Punkte nicht gespeichert sind, obwohl sich der Rest davor geändert hat */
  unsure: number;
}

/** Spielstand vor der Aufnahme i */
export const gameBefore = (g: Game, i: number): Game => ({ ...g, visits: g.visits.slice(0, i), buf: [], board: undefined, reads: undefined });

/** Computerwürfe und Ausbullen lassen sich nicht korrigieren */
export const canCorrect = (v: Visit): boolean => !isBullOff(v) && !isBot(v.playerId);

/** Around the Clock, Bob's 27: Treffer bleiben Treffer, bekommen aber das Feld, das jetzt dran ist */
export function hitDarts(g: Game, darts: Dart[]): Dart[] {
  let n = 0;
  return darts.map(d => (d === 'M' ? d : hitTargetDart(g, g.type === 'atc' ? atcAt(g, n++).i : hitState(g).players[currentPlayer(g)].i)));
}

export function correctVisit(g: Game, i: number, v: Visit): Correction {
  const t = gameBefore(g, i), out: Correction = { visits: t.visits, cut: 0, bust: 0, unsure: 0 };
  t.visits.push({ ...v, seq: g.visits[i].seq });
  for (let k = i + 1; k < g.visits.length && !isOver(t); k++) {
    const old = g.visits[k], r = replay(t, old, g.reads?.[k]?.map(e => e.d), out);
    if (!r) break;
    t.visits.push({ ...r, seq: old.seq });
  }
  out.cut = g.visits.length - t.visits.length;
  return out;
}

/** Spätere Aufnahme auf den neuen Stand umrechnen; null = passt nicht mehr. raw = Darts vom Board, auch die nach dem Überwerfen */
function replay(t: Game, v: Visit, raw: Dart[] | undefined, out: Correction): Visit | null {
  if (isBullOff(v)) return x01BullDue(t) ? x01BullVisit(t, v.playerId) : null;
  if (currentPlayer(t) !== v.playerId) return null;
  if (t.type === 'atc' || t.type === 'bob') return hitVisit(t, v.darts ? hitDarts(t, v.darts) : v.score);
  if (t.type === 'c80') {
    const { target } = x01Cur(t);
    if (target === v.target) return v;
    // Andere Zahl als angezeigt war: das Ergebnis (Check oder nicht) bleibt
    return c80Visit(t, v.finish ? Math.max(v.dartsThrown, checkoutRoute(target!)?.length ?? 3) as 1 | 2 | 3 : 0);
  }
  if (t.type !== 'x01' && !isCo(t)) return v;          // hängt nicht vom Stand davor ab

  const cur = x01Cur(t);
  if (cur.leg !== v.leg) return null;
  if (cur.rest === v.restBefore && cur.target === v.target) return v;
  const keepBust = () => { out.unsure++; return { ...v, restBefore: cur.rest, target: cur.target }; };
  let n: Visit;
  if (raw || v.darts) {
    const darts = [...(raw ?? v.darts!)];
    if (x01EvalDarts(t, darts).state === 'open' && darts.length < 3) {
      if (!raw) return v.bust ? keepBust() : null;     // Die Darts nach dem Überwerfen oder Check fehlen
      while (darts.length < 3) darts.push('M');
    }
    const e = x01EvalDarts(t, darts);
    n = x01VisitFromDarts(t, darts.slice(0, e.state === 'open' ? 3 : e.used))!;
  } else if (v.bust) return keepBust();
  else {
    const chk = x01CheckTotal(t, v.score), dd = chk.kind !== 'invalid' && chk.askDouble && doubleRange(cur.rest, false)[1] > 0 ? DD_UNKNOWN : 0;
    n = x01VisitFromTotal(t, v.score, v.dartsThrown, dd);
  }
  if (n.finish !== v.finish) return null;
  if (n.bust && !v.bust) out.bust++;
  return n;
}
