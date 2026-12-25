export type Pt = [number, number];

/** Ansicht von vorne: Kantenlänge in Board-mm (Zahlenring mit etwas Rand), Bullmitte in der Mitte */
export const VIEW = 456;
const C = VIEW / 2, R = 166;   // Mitte des Doppelrings
/** Mitte der Doppelfelder 20, 6, 3 und 11 in der Ansicht von vorne */
export const ALIGN_NAMES = ['20', '6', '3', '11'] as const;
export const ALIGN_TO: Pt[] = [[C, C - R], [C + R, C], [C, C + R], [C - R, C]];

/**
 * Projektive Abbildung, die vier Punkte auf vier andere legt (a b c / d e f / g h i); null, wenn die Punkte nichts taugen.
 * Gerechnet um die Mitte der Punkte: so bleibt es auch stabil, wenn der Horizont der Kamera nah am Ursprung liegt.
 */
export function homography(from: Pt[], to: Pt[]): number[] | null {
  if (!convex(from)) return null;
  const M: number[][] = [], cx = from.reduce((s, p) => s + p[0], 0) / 4, cy = from.reduce((s, p) => s + p[1], 0) / 4;
  from.forEach(([px, py], i) => {
    const x = px - cx, y = py - cy;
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
  const [a, b, c, d, e, f, g, h] = M.map((row, i) => row[8] / row[i]);
  return [a, b, c - a * cx - b * cy, d, e, f - d * cx - e * cy, g, h, 1 - g * cx - h * cy];
}

/** Viereck ohne Überschneidung, im Uhrzeigersinn wie 20 → 6 → 3 → 11 (y nach unten) */
function convex(p: Pt[]): boolean {
  return p.length === 4 && p.every((a, i) => {
    const b = p[(i + 1) % 4], c = p[(i + 2) % 4];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 1e-6;
  });
}

export const project = ([a, b, c, d, e, f, g, h, i]: number[], [x, y]: Pt): Pt => { const w = g * x + h * y + i; return [(a * x + b * y + c) / w, (d * x + e * y + f) / w]; };

/** Dreieck der Ansicht (leicht vergrößert gegen Nähte) und die lineare Abbildung Bild → Ansicht, passend für setTransform */
export interface Tri { at: [Pt, Pt, Pt]; m: [number, number, number, number, number, number] }

/**
 * Ansicht von vorne als Netz kleiner Dreiecke, in denen die Verzerrung fast linear ist. So lässt sie sich mit dem einfachen
 * Canvas zeichnen. CSS matrix3d ginge kürzer, bleibt aber mit manchen Grafikkarten schwarz (GeForce GT 710 mit nouveau).
 */
export function mesh(image: Pt[], n = 16): Tri[] {
  const g = homography(ALIGN_TO, image);
  if (!g || !convex(image)) return [];
  const s = VIEW / n, out: Tri[] = [];
  const add = (v: [Pt, Pt, Pt]) => {
    if (v.every(([x, y]) => Math.hypot(x - C, y - C) > C + s)) return;     // außerhalb des runden Ausschnitts
    const [[x0, y0], [x1, y1], [x2, y2]] = v.map(p => project(g, p)), [[u0, v0], [u1, v1], [u2, v2]] = v;
    const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(det) < 1e-6) return;
    const lin = (p0: number, p1: number, p2: number) => {
      const a = ((p1 - p0) * (y2 - y0) - (p2 - p0) * (y1 - y0)) / det, c = ((p2 - p0) * (x1 - x0) - (p1 - p0) * (x2 - x0)) / det;
      return [a, c, p0 - a * x0 - c * y0];
    };
    const [a, c, e] = lin(u0, u1, u2), [b, d, f] = lin(v0, v1, v2), mx = (u0 + u1 + u2) / 3, my = (v0 + v1 + v2) / 3;
    out.push({ m: [a, b, c, d, e, f], at: v.map(([x, y]) => { const l = Math.hypot(x - mx, y - my); return [x + (x - mx) / l, y + (y - my) / l]; }) as [Pt, Pt, Pt] });
  };
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const x = i * s, y = j * s;
    add([[x, y], [x + s, y], [x, y + s]]);
    add([[x + s, y], [x + s, y + s], [x, y + s]]);
  }
  return out;
}
