import { BOARD_UI } from '../data/board';
import { ALIGN_TO, VIEW, cssMatrix, homography, type Pt } from '../domain/homography';

/** Welche Kamera, und wo in ihrem Bild (0–1) die Doppelfelder 20, 6, 3 und 11 liegen. Je Gerät gespeichert. */
export interface Align { cam: number; pts: Pt[] }
const KEY = 'dartclub.board.align';
let align: Align | null = null;
try { align = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { /* neu einrichten */ }
if (align && !homography(align.pts ?? [], ALIGN_TO)) align = null;
export const getAlign = () => align;
export function setAlign(a: Align | null) {
  align = a;
  try { if (a) localStorage.setItem(KEY, JSON.stringify(a)); else localStorage.removeItem(KEY); } catch { /* nur diese Sitzung */ }
}

/**
 * Live-Bild einer Kamera: <board-live cam="0" pts="…"> von vorne entzerrt, ohne pts unverändert.
 * Eigenes Element, damit die Verbindung beim Neuzeichnen stehen bleibt und beim Verlassen sicher endet.
 * Entzerrt wird im Browser, OpenDarts liefert nur sein kleines Vorschaubild.
 */
class BoardLive extends HTMLElement {
  static observedAttributes = ['cam', 'pts'];
  private img = document.createElement('img');
  private box = document.createElement('div');
  private retry: ReturnType<typeof setTimeout> | undefined;
  private size = new ResizeObserver(() => this.fit());
  private vis = () => (document.hidden ? this.stop() : this.play());

  connectedCallback() {
    this.img.alt = 'Live-Bild vom Board';
    this.img.draggable = false;
    this.img.onload = () => this.fit();
    this.img.onerror = () => { if (this.img.getAttribute('src')) { this.stop(); this.retry = setTimeout(() => this.play(), 4000); } };
    if (!this.box.isConnected) { this.box.append(this.img); this.append(this.box); }
    this.size.observe(this);
    document.addEventListener('visibilitychange', this.vis);
    this.play();
  }
  disconnectedCallback() { document.removeEventListener('visibilitychange', this.vis); this.size.disconnect(); this.stop(); }
  attributeChangedCallback(name: string) { if (!this.isConnected) return; if (name === 'cam') { this.stop(); this.play(); } this.fit(); }

  private play() {
    clearTimeout(this.retry);
    if (document.hidden || !this.isConnected || this.img.getAttribute('src')) return;
    this.img.src = `${BOARD_UI}/api/cameras/${this.getAttribute('cam') ?? 0}/stream.mjpg?t=${Date.now()}`;
  }
  private stop() { clearTimeout(this.retry); this.img.removeAttribute('src'); }

  private fit() {
    const pts = this.getAttribute('pts'), w = this.img.naturalWidth, h = this.img.naturalHeight;
    this.classList.toggle('front', !!pts);
    if (!pts) { this.box.style.cssText = this.img.style.cssText = ''; return; }
    const m = w && h ? homography((JSON.parse(pts) as Pt[]).map(([x, y]) => [x * w, y * h]), ALIGN_TO) : null;
    this.img.style.cssText = m ? `width:${w}px;height:${h}px;transform:${cssMatrix(m)}` : 'visibility:hidden';
    const s = Math.min(this.clientWidth, this.clientHeight) / VIEW;
    this.box.style.cssText = `width:${VIEW}px;height:${VIEW}px;transform:translate(-50%,-50%) scale(${s})`;
  }
}
customElements.define('board-live', BoardLive);
