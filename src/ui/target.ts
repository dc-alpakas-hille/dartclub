import { html, svg } from 'lit-html';
import { parseDart } from '../domain/darts';
import { ORDER, REAL } from '../domain/heat';
import type { Dart } from '../domain/types';

/** Radien: Bullseye, Bull außen, Triple innen/außen, Doppel innen/außen */
interface Radii { bull: number; outer: number; t0: number; t1: number; d0: number; d1: number }
/** Gezeichnetes Board: schmale Ringe breiter, damit Doppel und Triple auch klein gut zu erkennen sind */
const DRAWN: Radii = { bull: 11, outer: 24, t0: 88, t1: 110, d0: 148, d1: 170 };

const pt = (r: number, deg: number) => { const a = (deg * Math.PI) / 180; return `${(r * Math.sin(a)).toFixed(2)} ${(-r * Math.cos(a)).toFixed(2)}`; };
const cell = (k: number, r0: number, r1: number) => {
  const a = k * 18 - 9, b = a + 18;
  return `M${pt(r0, a)}L${pt(r1, a)}A${r1} ${r1} 0 0 1 ${pt(r1, b)}L${pt(r0, b)}A${r0} ${r0} 0 0 0 ${pt(r0, a)}Z`;
};
const disc = (r: number) => `M0 ${-r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 ${-r}Z`;

/** Umriss des Bereichs, der gerade zählt. 'S…' = ganzes Feld (beim Bull samt äußerem Ring), only = nur Einfach, ohne Doppel und Triple, grow = Abstand in mm nach außen */
function area(d: Dart, R: Radii, only: boolean, grow = 0): string {
  const { n, m } = parseDart(d);
  if (n === 25) return only ? disc(R.outer + grow) + disc(R.bull) : disc((m === 1 ? R.outer : R.bull) + grow);
  const k = ORDER.indexOf(n);
  if (only) return cell(k, R.outer, R.t0) + cell(k, R.t1, R.d0);
  return m === 1 ? cell(k, R.outer, R.d1 + grow) : m === 2 ? cell(k, R.d0 - grow, R.d1 + grow) : cell(k, R.t0 - grow, R.t1 + grow);
}

/** Rahmen um das Zielfeld, etwas außerhalb, damit schmale Ringe und Darts darin sichtbar bleiben. Für Foto und Live-Bild (viewBox um die Bullmitte, in mm) */
export const targetFrame = (d: Dart, only = false, R = REAL) => { const p = area(d, R, only, 3); return svg`<path class="tfr dark" d=${p}/><path class="tfr" d=${p}/>`; };

const FACE = ORDER.map((_, k) => {
  const odd = k % 2, single = odd ? 'li' : 'da', ring = odd ? 'gr' : 're';
  return svg`<path class=${single} d=${cell(k, DRAWN.outer, DRAWN.d0)}/><path class=${ring} d=${cell(k, DRAWN.t0, DRAWN.t1)}/><path class=${ring} d=${cell(k, DRAWN.d0, DRAWN.d1)}/>`;
});

/** Board in echten Maßen für die Heatmap: dunkel, damit nur die Würfe Farbe haben. heat = Bild der Wurfdichte, hint = Text je Feld beim Draufzeigen */
export function heatBoard(heat: string, label: string, hint: (d: Dart) => string) {
  const fields: [Dart, boolean][] = [...ORDER.flatMap(n => [[`S${n}`, true], [`T${n}`, false], [`D${n}`, false]] as [Dart, boolean][]), ['S25', true], ['D25', false]];
  return html`<svg class="tboard heat" viewBox="-206 -206 412 412" role="img" aria-label=${label}>
    <clipPath id="hclip"><circle r="205"/></clipPath><circle class="rim" r="205"/>
    ${ORDER.map((_, k) => svg`<path class=${k % 2 ? 'li' : 'da'} d=${cell(k, REAL.outer, REAL.d1)}/>`)}
    <image href=${heat} x="-206" y="-206" width="412" height="412" clip-path="url(#hclip)"/>
    ${ORDER.map((x, k) => { const [tx, ty] = pt(188, k * 18).split(' '); return svg`<text x=${tx} y=${ty}>${x}</text>`; })}
    ${fields.map(([d, only]) => svg`<path class="wire" fill-rule="evenodd" d=${area(d, REAL, only)}><title>${hint(d)}</title></path>`)}</svg>`;
}

/** Gezeichnetes Board mit umrahmtem Zielfeld, wenn es kein Kamerabild gibt */
export function targetBoard(d: Dart, only = false) {
  const { n } = parseDart(d);
  return html`<svg class="tboard" viewBox="-206 -206 412 412" role="img" aria-label="Zielfeld auf dem Board">
    <circle class="rim" r="205"/>${FACE}<circle class="gr" r=${DRAWN.outer}/><circle class="re" r=${DRAWN.bull}/>
    ${ORDER.map((x, k) => { const [tx, ty] = pt(188, k * 18).split(' '); return svg`<text class=${x === n ? 'on' : ''} x=${tx} y=${ty}>${x}</text>`; })}
    <path class="tfill" fill-rule="evenodd" d=${area(d, DRAWN, only)}/>${targetFrame(d, only, DRAWN)}</svg>`;
}
