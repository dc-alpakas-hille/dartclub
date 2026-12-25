export type Pt = [number, number];

/** Ansicht von vorne: Kantenlänge in Board-mm (Zahlenring mit etwas Rand), Bullmitte in der Mitte */
export const VIEW = 456;
const C = VIEW / 2, R = 166;   // Mitte des Doppelrings
/** Mitte der Doppelfelder 20, 6, 3 und 11 in der Ansicht von vorne */
export const ALIGN_NAMES = ['20', '6', '3', '11'] as const;
export const ALIGN_TO: Pt[] = [[C, C - R], [C + R, C], [C, C + R], [C - R, C]];

/** Projektive Abbildung, die vier Punkte auf vier andere legt (a b c / d e f / g h 1); null, wenn die Punkte nichts taugen */
export function homography(from: Pt[], to: Pt[]): number[] | null {
  if (!convex(from)) return null;
  const M: number[][] = [];
  from.forEach(([x, y], i) => {
    const [u, v] = to[i];
    M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  });
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 8; r++) if (r !== c) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k < 9; k++) M[r][k] -= f * M[c][k];
    }
  }
  return [...M.map((row, i) => row[8] / row[i]), 1];
}

/** Viereck ohne Überschneidung, im Uhrzeigersinn wie 20 → 6 → 3 → 11 (y nach unten) */
function convex(p: Pt[]): boolean {
  return p.length === 4 && p.every((a, i) => {
    const b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 1e-6;
  });
}

/** Als CSS-Transformation (transform-origin 0 0) */
export const cssMatrix = ([a, b, c, d, e, f, g, h, i]: number[]) => `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].join(',')})`;
