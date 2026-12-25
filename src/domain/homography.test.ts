import { describe, expect, it } from 'vitest';
import { ALIGN_TO, VIEW, homography, mesh, type Pt } from './homography';

const at = (h: number[], [x, y]: Pt): Pt => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };

describe('Live-Bild entzerren', () => {
  // Kamera schräg von oben: bekannte Abbildung Board → Bild
  const cam = [1.1, 0.2, 180, 0.05, 0.7, 60, 0.0002, 0.0011, 1];
  it('macht eine schräge Ansicht am ganzen Board rückgängig', () => {
    const h = homography(ALIGN_TO.map(p => at(cam, p)), ALIGN_TO)!;
    for (const p of [[228, 228], [228, 125], [60, 300], [390, 90]] as Pt[]) at(h, at(cam, p)).forEach((v, i) => expect(v).toBeCloseTo(p[i], 4));
  });
  // Stark schräge Kamera: der Horizont der Boardebene läuft durchs Bild
  it('rechnet auch richtig, wenn die Bildecke hinter dem Horizont liegt', () => {
    const D = 350, F = 450, t = (-65 * Math.PI) / 180, sin = Math.sin(t), cos = Math.cos(t);   // Kamera unter dem Board, stark schräg
    const steep = ([px, py]: Pt): Pt => { const x = px - VIEW / 2, y = py - VIEW / 2, z = D + y * sin; return [480 + (F * x) / z, 270 + (F * y * cos) / z]; };
    const h = homography(ALIGN_TO.map(steep), ALIGN_TO)!;
    expect(h[8]).toBeLessThan(0);                    // Bildecke (0,0) liegt dahinter
    for (const p of [...ALIGN_TO, [228, 228], [30, 228], [228, 30]] as Pt[]) {
      const q = steep(p);
      expect(h[6] * q[0] + h[7] * q[1] + h[8]).toBeGreaterThan(0);
      at(h, q).forEach((v, i) => expect(v).toBeCloseTo(p[i], 4));
    }
  });
  it('lehnt vertauschte oder zusammenfallende Punkte ab', () => {
    const [a, b, c, d] = ALIGN_TO;
    expect(homography([a, c, b, d], ALIGN_TO)).toBeNull();
    expect(homography([d, c, b, a], ALIGN_TO)).toBeNull();
    expect(homography([a, a, c, d], ALIGN_TO)).toBeNull();
  });
  it('zerlegt die Ansicht in Dreiecke, die auf unter 1 mm stimmen', () => {
    // Lage der ersten Kamera an Gerrits Board (Vorschaubild 960 × 540)
    const image: Pt[] = [[235, 216], [447, 121], [663, 213], [456, 389]], h = homography(image, ALIGN_TO)!, back = homography(ALIGN_TO, image)!;
    const tris = mesh(image);
    expect(tris.length).toBeGreaterThan(300);
    for (const { at: v, m: [a, b, c, d, e, f] } of tris) {
      const mid: Pt = [(v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][1] + v[1][1] + v[2][1]) / 3], [x, y] = at(back, mid);
      expect(Math.hypot(a * x + c * y + e - mid[0], b * x + d * y + f - mid[1])).toBeLessThan(1);
      at(h, [x, y]).forEach((q, i) => expect(q).toBeCloseTo(mid[i], 4));
    }
  });
  it('liefert kein Netz für unbrauchbare Punkte', () => { expect(mesh([[0, 0], [0, 0], [1, 1], [2, 2]])).toEqual([]); });
});
