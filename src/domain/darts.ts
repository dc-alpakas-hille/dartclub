import type { Dart } from './types';

export interface ParsedDart { n: number; m: 0 | 1 | 2 | 3; v: number }

/** 'T20' → {n:20,m:3,v:60}; 'M' → {n:0,m:0,v:0} */
export function parseDart(d: Dart): ParsedDart {
  if (d === 'M') return { n: 0, m: 0, v: 0 };
  const m = ({ S: 1, D: 2, T: 3 } as const)[d[0] as 'S' | 'D' | 'T'];
  const n = Number(d.slice(1));
  if (!m || !Number.isInteger(n) || !((n >= 1 && n <= 20) || n === 25) || (n === 25 && m === 3)) {
    throw new Error('Ungültiger Dart: ' + d);
  }
  return { n, m, v: n * m };
}

export const dart = (n: number, m: number): Dart => (m === 0 ? 'M' : ['', 'S', 'D', 'T'][m] + n);

/** Anzeige: 20, D16, T19, 25, Bull, – */
export function dartLabel(d: Dart): string {
  const p = parseDart(d);
  if (!p.m) return '–';
  if (p.n === 25) return p.m === 2 ? 'Bull' : '25';
  return (p.m === 1 ? '' : p.m === 2 ? 'D' : 'T') + p.n;
}

export const dartValue = (d: Dart) => parseDart(d).v;
export const isDouble = (d: Dart) => parseDart(d).m === 2;

/** Mit drei Darts nicht erreichbare Aufnahmen */
export const IMPOSSIBLE = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
export const validVisitScore = (s: number) => Number.isInteger(s) && s >= 0 && s <= 180 && !IMPOSSIBLE.has(s);
