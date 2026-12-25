import { describe, expect, it } from 'vitest';
import { ALIGN_TO, homography, type Pt } from './homography';

const at = (h: number[], [x, y]: Pt): Pt => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };

describe('Live-Bild entzerren', () => {
  // Kamera schräg von oben: bekannte Abbildung Board → Bild
  const cam = [1.1, 0.2, 180, 0.05, 0.7, 60, 0.0002, 0.0011, 1];
  it('macht eine schräge Ansicht am ganzen Board rückgängig', () => {
    const h = homography(ALIGN_TO.map(p => at(cam, p)), ALIGN_TO)!;
    for (const p of [[228, 228], [228, 125], [60, 300], [390, 90]] as Pt[]) at(h, at(cam, p)).forEach((v, i) => expect(v).toBeCloseTo(p[i], 4));
  });
  it('lehnt vertauschte oder zusammenfallende Punkte ab', () => {
    const [a, b, c, d] = ALIGN_TO;
    expect(homography([a, c, b, d], ALIGN_TO)).toBeNull();
    expect(homography([d, c, b, a], ALIGN_TO)).toBeNull();
    expect(homography([a, a, c, d], ALIGN_TO)).toBeNull();
  });
});
