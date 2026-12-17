/**
 * Computergegner für X01-Training.
 *
 * Der Computer zielt wie ein Spieler: auf T20 zum Punkten, ab 170 auf den Checkout-Weg.
 * Jeder Dart trifft mit einer Wahrscheinlichkeit, die von der Spielstärke abhängt; daneben
 * landet er im gleichen Segment, im Nachbarsegment oder (beim Doppel) außerhalb des Boards.
 * Die Genauigkeit je Stufe ist so eingestellt, dass der 3-Dart-Durchschnitt ungefähr dem
 * Stufennamen entspricht (siehe bot.test.ts).
 */
import { checkoutRoute } from './checkout';
import { parseDart } from './darts';
import type { Dart } from './types';

export const BOT_PREFIX = 'bot:';
export const isBot = (pid: string | null | undefined): boolean => !!pid && pid.startsWith(BOT_PREFIX);

/** Stufen: Ziel-Durchschnitt, Bezeichnung und die dafür eingestellte Treffergenauigkeit */
export const BOT_LEVELS: { avg: number; label: string; acc: number }[] = [
  { avg: 30, label: 'Einsteiger', acc: 0.055 }, { avg: 40, label: 'Hobby', acc: 0.104 },
  { avg: 45, label: 'Liga', acc: 0.136 }, { avg: 50, label: 'Liga', acc: 0.168 }, { avg: 55, label: 'Liga', acc: 0.203 },
  { avg: 60, label: 'Liga', acc: 0.238 }, { avg: 65, label: 'Liga', acc: 0.2755 }, { avg: 70, label: 'Liga', acc: 0.313 },
  { avg: 80, label: 'Stark', acc: 0.375 },
];

/** Spieler-ID eines Computers: bot:<Ø>:<laufende Nummer>, damit mehrere gleich starke möglich sind */
export const botId = (avg: number, n = 1) => `${BOT_PREFIX}${avg}:${n}`;
export const botAvg = (pid: string) => Number(pid.split(':')[1]) || 50;
export const botName = (pid: string) => {
  const n = Number(pid.split(':')[2]) || 1;
  return `Computer Ø ${botAvg(pid)}${n > 1 ? ' (' + n + ')' : ''}`;
};
const accOf = (avg: number) => {
  const L = BOT_LEVELS;
  if (avg <= L[0].avg) return L[0].acc;
  for (let i = 1; i < L.length; i++) if (avg <= L[i].avg) {
    const a = L[i - 1], b = L[i], f = (avg - a.avg) / (b.avg - a.avg);
    return a.acc + f * (b.acc - a.acc);
  }
  return L[L.length - 1].acc;
};

const RING = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const neighbour = (n: number, rnd: () => number) => { const i = RING.indexOf(n); return RING[(i + (rnd() < 0.5 ? 1 : RING.length - 1)) % RING.length]; };
const anySeg = (rnd: () => number) => RING[Math.floor(rnd() * RING.length)];

/** Wo landet ein Dart, der auf `aim` (z. B. T20, D16, S5, S25, D25) geworfen wird? */
export function throwAt(aim: Dart, acc: number, rnd: () => number = Math.random): Dart {
  const { n, m } = parseDart(aim);
  const r = rnd();
  if (n === 25) {
    const hit = m === 2 ? acc * 0.55 : 0.3 + acc * 0.4;
    if (r < hit) return aim;
    if (r < hit + 0.3) return m === 2 ? 'S25' : (rnd() < 0.25 ? 'D25' : 'S' + anySeg(rnd));
    return 'S' + anySeg(rnd);
  }
  if (m === 3) {
    if (r < acc) return aim;
    const q = rnd();
    if (q < 0.6) return 'S' + n;
    const nb = neighbour(n, rnd);
    return q < 0.92 ? 'S' + nb : 'T' + nb;
  }
  if (m === 2) {
    if (r < acc * 0.85 + 0.03) return aim;
    const q = rnd();
    if (q < 0.45) return 'S' + n;
    if (q < 0.8) return 'M';
    return rnd() < 0.5 ? 'D' + neighbour(n, rnd) : 'S' + neighbour(n, rnd);
  }
  if (r < 0.72 + acc * 0.25) return aim;
  const q = rnd();
  if (q < 0.15 + acc * 0.2) return (rnd() < 0.5 ? 'T' : 'D') + n;
  return 'S' + neighbour(n, rnd);
}

const label = (l: string): Dart => (l === 'Bull' ? 'D25' : l === '25' ? 'S25' : /^[TD]/.test(l) ? l : 'S' + l);

/** Worauf zielt der Computer bei diesem Rest? */
export function aimFor(rest: number, dout: boolean): Dart {
  if (dout) {
    const route = rest <= 170 ? checkoutRoute(rest) : null;
    if (route) return label(route[0]);
    if (rest > 60) return 'T20';
    // kein Checkout möglich (z. B. 3 oder 59 ohne Weg): auf ein gerades Doppel stellen
    return rest > 40 ? 'S' + Math.min(20, rest - 40 || 1) : rest % 2 ? 'S1' : 'D' + rest / 2;
  }
  if (rest > 60) return 'T20';
  if (rest === 50) return 'D25';
  if (rest === 25) return 'S25';
  if (rest <= 20) return 'S' + rest;
  if (rest <= 40 && rest % 2 === 0) return 'D' + rest / 2;
  if (rest % 3 === 0) return 'T' + rest / 3;
  return 'S' + Math.min(20, rest - 20);
}

/** Eine Aufnahme des Computers: bis zu drei Darts, stoppt bei Check oder Überwerfen */
export function botVisit(rest: number, dout: boolean, avg: number, rnd: () => number = Math.random): Dart[] {
  const acc = accOf(avg), out: Dart[] = [];
  let r = rest;
  for (let i = 0; i < 3; i++) {
    const d = throwAt(aimFor(r, dout), acc, rnd), p = parseDart(d);
    out.push(d);
    const nr = r - p.v;
    if (nr === 0 && (!dout || p.m === 2)) break;               // Check
    if (nr < 0 || (dout && nr < 2)) break;                      // überworfen
    r = nr;
  }
  return out;
}
