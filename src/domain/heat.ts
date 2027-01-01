import { dart } from './darts';
import type { Dart, XY } from './types';

/** Zahlen im Uhrzeigersinn, 20 oben */
export const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** Echte Radien in mm: Bullseye, Bull außen, Triple innen/außen, Doppel innen/außen */
export const REAL = { bull: 6.35, outer: 15.9, t0: 99, t1: 107, d0: 162, d1: 170 };

/** Feld, in dem ein Einstich liegt; 'M' = außerhalb der Doppel */
export function fieldAt([x, y]: XY): Dart {
  const r = Math.hypot(x, y);
  if (r <= REAL.bull) return 'D25';
  if (r <= REAL.outer) return 'S25';
  if (r > REAL.d1) return 'M';
  const n = ORDER[Math.round(((Math.atan2(x, y) * 180) / Math.PI + 360) / 18) % 20];
  return dart(n, r >= REAL.d0 ? 2 : r >= REAL.t0 && r <= REAL.t1 ? 3 : 1);
}

/** Alle Einstiche aus mehreren Aufnahmen */
export const allSpots = (visits: { spots?: (XY | null)[] | null }[]): XY[] => visits.flatMap(v => v.spots ?? []).filter((p): p is XY => !!p);

/** Treffer je Feld, häufigste zuerst */
export function fieldCounts(spots: XY[]): { d: Dart; n: number }[] {
  const m = new Map<Dart, number>();
  for (const s of spots) { const d = fieldAt(s); m.set(d, (m.get(d) ?? 0) + 1); }
  return [...m].map(([d, n]) => ({ d, n })).sort((a, b) => b.n - a.n);
}

/** Streuung des Weichzeichners in mm: wenige Würfe ergeben breite Flecken, viele ein scharfes Bild */
export const blur = (n: number) => Math.min(14, Math.max(5, 24 * n ** -0.25));

/**
 * Wurfdichte als Raster mit size × size Feldern von -half bis +half mm (Zeile 0 oben), Höchstwert 1.
 * Erst zählen, dann waagerecht und senkrecht weichzeichnen: der Aufwand hängt kaum von der Zahl der Würfe ab.
 */
export function density(spots: XY[], size: number, half: number, sigma = blur(spots.length)): Float32Array {
  const cell = (2 * half) / size, s = sigma / cell, k = Math.ceil(3 * s);
  const w = Array.from({ length: 2 * k + 1 }, (_, i) => Math.exp(-((i - k) ** 2) / (2 * s * s)));
  let g = new Float32Array(size * size);
  for (const [x, y] of spots) {
    const c = Math.floor((x + half) / cell), r = Math.floor((half - y) / cell);
    if (c >= 0 && r >= 0 && c < size && r < size) g[r * size + c]++;
  }
  for (const [step, line] of [[1, size], [size, 1]]) {
    const out = new Float32Array(size * size);
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) {
      const v = g[a * line + b * step];
      if (v) for (let i = Math.max(0, b - k); i <= Math.min(size - 1, b + k); i++) out[a * line + i * step] += v * w[i - b + k];
    }
    g = out;
  }
  const max = g.reduce((a, b) => Math.max(a, b), 0);
  return max ? g.map(v => v / max) : g;
}
