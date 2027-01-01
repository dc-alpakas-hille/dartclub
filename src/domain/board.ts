import { atcAt, atwVisit, criVisit, currentPlayer, hitState, hitTargetDart, hitVisit, hsVisit, isCo, singleOnly, wuVisit, x01EvalDarts, x01VisitFromDarts } from './engine';
import { parseDart } from './darts';
import type { Dart, Game, Visit, XY } from './types';

/**
 * Board-Modus: Würfe aus OpenDarts (Kameras am Board) in Aufnahmen der App übersetzen.
 * OpenDarts schickt bei jeder Änderung den vollständigen Stand der laufenden Aufnahme (docs/RETAIL_API.md dort).
 */
export interface BoardDart { label?: string; sector: number; ring: string; value?: number; /** in OpenDarts von Hand geändert */ corrected?: boolean; /** Einstich, von src/data/board.ts aus der Wurfmeldung ergänzt */ xy?: XY }
export interface BoardState { type: 'state'; event: string; status: string; running?: boolean; visit: string | null; n_darts: number; darts: BoardDart[] }

/**
 * Dart der laufenden Aufnahme. i = Position in der Board-Aufnahme, fehlt bei von Hand eingetragenen; fix = von Hand korrigiert.
 * Für die Erkennungsquote: src = was die Kameras gelesen haben (null = nichts Lesbares), hand = nicht erkannt und nachgetragen,
 * pad = beim Zurückholen einer Aufnahme als daneben aufgefüllt
 */
export interface Entry { d: Dart; i?: number; fix?: boolean; unread?: boolean; src?: Dart | null; hand?: boolean; pad?: boolean; /** Einstich laut Kameras */ xy?: XY }

export interface BoardTurn {
  entries: Entry[];
  /** Board-Aufnahme, zu der die Darts gehören */
  visit: string | null;
  /** Schon gebuchte oder verworfene Board-Aufnahme: weitere Meldungen dazu nicht mehr übernehmen */
  done: string | null;
  /** Ohne Board weitergezählt: Darts, die beim Wiederverbinden noch stecken, sind schon eingetragen */
  manual?: boolean;
}
export const newTurn = (): BoardTurn => ({ entries: [], visit: null, done: null });

const MULT: Record<string, 'S' | 'D' | 'T'> = { single_inner: 'S', single_outer: 'S', double: 'D', treble: 'T' };

/** Wurf vom Board in Kurzschreibweise; null = steckt, konnte aber nicht gelesen werden */
export function fromBoard(b: BoardDart): Dart | null {
  if (b.ring === 'bull') return 'D25';
  if (b.ring === 'outer_bull') return 'S25';
  if (b.ring === 'miss') return 'M';
  const m = MULT[b.ring];
  return m && Number.isInteger(b.sector) && b.sector >= 1 && b.sector <= 20 ? m + b.sector : null;
}

export const turnDarts = (t: BoardTurn): Dart[] => t.entries.map(e => e.d);

/** Hat jemand den Zwischenstand anders geändert (Rückgängig, App neu geladen), gilt dieser als von Hand eingetragen. */
export function adopt(g: Game, t: BoardTurn): void {
  const buf = g.buf ?? [];
  if (shownDarts(g, t).join() !== buf.join()) t.entries = buf.map(d => ({ d }));
}

/** Zwischenstand für die Spielanzeige (bei Around the Clock und Bob's 27 als Treffer oder daneben) */
export const shownDarts = (g: Game, t: BoardTurn): Dart[] => (g.type === 'atc' || g.type === 'bob' ? asHits(g, turnDarts(t)) : turnDarts(t));

/** Meldung vom Board übernehmen. 'end' = Darts gezogen, die Aufnahme ist fertig. */
export function applyState(t: BoardTurn, s: BoardState): 'none' | 'changed' | 'end' {
  if (s.event === 'visit_complete' || s.event === 'manual_reset') {
    const open = t.visit !== null;
    t.done = t.visit ?? t.done; t.visit = null;
    if (!open) return 'none';
    if (s.event === 'visit_complete') return 'end';
    t.entries = t.entries.filter(e => e.i === undefined || e.fix);
    return 'changed';
  }
  if (s.event === 'hello') {
    if (t.manual && s.darts.length) t.done = s.visit;
    t.manual = false;
  }
  if (!s.visit || !s.darts.length || s.visit === t.done) return 'none';
  // Neue Board-Aufnahme, obwohl das Ziehen der alten nicht gemeldet wurde (Verbindung weg): alte Darts behalten, nicht vermischen
  if (t.visit && t.visit !== s.visit) t.entries.forEach(e => { delete e.i; });
  t.visit = s.visit;
  let ch = false;
  s.darts.forEach((b, i) => {
    const d = fromBoard(b), e = t.entries.find(x => x.i === i);
    if (e) {
      if (!b.corrected) e.src = d;
      if (b.xy) e.xy = b.xy;
      if (!e.fix && (e.d !== (d ?? 'M') || !!e.unread !== (d === null))) { e.d = d ?? 'M'; e.unread = d === null; ch = true; }
    } else if (t.entries.length < 3) { t.entries.push({ d: d ?? 'M', i, unread: d === null, src: b.corrected ? null : d, ...(b.xy ? { xy: b.xy } : {}) }); ch = true; }
  });
  return ch ? 'changed' : 'none';
}

/** Dart an Position k von Hand setzen oder (k = Anzahl) nachtragen */
export function setEntry(t: BoardTurn, k: number, d: Dart): void {
  const e = t.entries[k];
  if (e) t.entries[k] = { ...e, d, fix: true, unread: false, hand: e.hand || e.pad };
  else if (t.entries.length < 3) t.entries.push({ d, hand: true });
}

/** Erkennung: n Darts gezählt, bad davon falsch gelesen, nicht lesbar oder von Hand nachgetragen */
export interface Recog { n: number; bad: number }
/** Darts ohne Herkunft (vor dem Verbinden eingetippt) sagen nichts über die Erkennung und zählen nicht mit. */
export function recog(entries: Entry[]): Recog {
  const xs = entries.filter(e => e.hand || e.src !== undefined);
  return { n: xs.length, bad: xs.filter(e => e.hand || e.src !== e.d).length };
}
export const recogGame = (g: Game): Recog => recog(Object.values(g.reads ?? {}).flat());

/** Einstiche einer Aufnahme für die Heatmap. Korrigierte Darts fallen heraus: dort haben die Kameras die falsche Stelle gesehen. */
export function spotsOf(entries: Entry[] | undefined): (XY | null)[] | undefined {
  const xs = (entries ?? []).map(e => (e.xy && e.src === e.d ? e.xy : null));
  return xs.some(Boolean) ? xs : undefined;
}

/** Quote als Text; solange es Fehler gibt, wird nie auf 100 % aufgerundet */
export function recogPct(r: Recog): { ok: string; bad: string } {
  const p = r.bad ? Math.max(1, Math.round(r.bad / r.n * 1000)) : 0, f = (x: number) => (x / 10).toFixed(1).replace('.', ',') + ' %';
  return { ok: f(1000 - p), bad: f(p) };
}

/** Gebuchte Aufnahme zum Korrigieren zurückholen, samt Herkunft der Darts; len = Darts der gebuchten Aufnahme */
export function reopen(t: BoardTurn, saved: Entry[], len: number): void {
  t.entries = saved.map(({ i: _, ...e }) => e);
  while (t.entries.length < len) t.entries.push({ d: 'M', pad: true });
}

/** Aufnahme gebucht: Rest der Board-Aufnahme nicht noch einmal zählen */
export function closeTurn(t: BoardTurn): void {
  t.done = t.visit ?? t.done; t.visit = null; t.entries = [];
}

/** Board wird neu eingelesen (Ziehen nicht erkannt): bisherige Darts bleiben als von Hand eingetragene stehen */
export function detach(t: BoardTurn): void {
  t.done = t.visit ?? t.done; t.visit = null;
  t.entries.forEach(e => { delete e.i; });
}

/** Around the Clock, Bob's 27: trifft der Dart das Feld, das gerade dran ist? Ergibt die Zieldarts der App ('M' = daneben). */
export function asHits(g: Game, darts: Dart[]): Dart[] {
  let n = 0;
  return darts.map(d => {
    const at = g.type === 'atc' ? atcAt(g, n) : { i: hitState(g).players[currentPlayer(g)].i, done: false };
    if (at.done) return 'M';
    const want = hitTargetDart(g, at.i), w = parseDart(want), p = parseDart(d);
    // „Ganzes Segment“: Einfach, Doppel und Triple zählen
    const hit = p.m > 0 && p.n === w.n && ((want[0] === 'S' && !singleOnly(g)) || p.m === w.m);
    if (hit) n++;
    return hit ? want : 'M';
  });
}

/** Fertige Aufnahme aus den Darts am Board; fehlende Darts zählen als daneben. */
export function boardVisit(g: Game, darts: Dart[]): Visit {
  const full = [...darts.slice(0, 3)];
  while (full.length < 3) full.push('M');
  if (g.type === 'cri') return criVisit(g, full);
  if (g.type === 'hs') return hsVisit(g, full);
  if (g.type === 'atw') return atwVisit(g, full);
  if (g.type === 'wu') return wuVisit(g, full);
  if (g.type === 'atc' || g.type === 'bob') return hitVisit(g, asHits(g, full));
  if (g.type === 'x01' || isCo(g) || g.type === 'c80') {
    // Nach Check oder Überwerfen geworfene Darts zählen nicht mehr
    const e = x01EvalDarts(g, full);
    return x01VisitFromDarts(g, full.slice(0, e.state === 'open' ? 3 : e.used))!;
  }
  throw new Error('Unbekanntes Spiel');
}

/**
 * Ansage nach der Aufnahme: Punkte bzw. 'bust', null = nichts ansagen.
 * Nur wo Punkte geworfen werden, also nicht bei Cricket, Around the Clock, Around the World, Bob's 27 und Warmup.
 */
export function visitCall(g: Game, v: Visit): string | null {
  if (!v.dartsThrown || !(g.type === 'x01' || isCo(g) || g.type === 'hs' || (g.type === 'c80' && v.darts))) return null;
  return v.bust ? 'bust' : v.score >= 0 && v.score <= 180 ? String(v.score) : null;
}

/** Ansage schon mit dem letzten Dart, bevor gezogen wird: sobald drei gelesene Darts stecken oder die Aufnahme vorher endet */
export function turnCall(g: Game, t: BoardTurn): string | null {
  const d = turnDarts(t);
  if (!d.length || t.entries.some(e => e.unread)) return null;
  const x = g.type === 'x01' || isCo(g) || g.type === 'c80';
  if (d.length < 3 && !(x && x01EvalDarts(g, d).state !== 'open')) return null;
  return visitCall(g, boardVisit(g, d));
}
