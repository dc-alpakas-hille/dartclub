import { BOARD_UI } from '../data/board';
import { ALIGN_TO, VIEW, homography, mesh, type Pt, type Tri } from '../domain/homography';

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
 * Entzerrt wird im Browser, OpenDarts liefert nur sein kleines Vorschaubild. Das <img> empfängt den Stream (unsichtbar),
 * gezeichnet wird auf ein Canvas.
 */
class BoardLive extends HTMLElement {
  static observedAttributes = ['cam', 'pts'];
  private img = document.createElement('img');
  private canvas = document.createElement('canvas');
  private tris: Tri[] = [];
  private ticker: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private size = new ResizeObserver(() => this.fit());
  private vis = () => (document.hidden ? this.stop() : this.play());

  connectedCallback() {
    this.img.alt = 'Live-Bild vom Board';
    this.img.draggable = false;
    this.img.onload = () => this.fit();
    this.img.onerror = () => { if (this.img.getAttribute('src')) { this.stop(); this.retry = setTimeout(() => this.play(), 4000); } };
    // Ganz nach vorn: den Zielrahmen dahinter verwaltet lit, und verschwindet er, entfernt lit alles bis zum Ende des Elements
    if (this.img.parentNode !== this) this.prepend(this.img, this.canvas);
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
  private stop() { clearTimeout(this.retry); clearInterval(this.ticker); this.ticker = undefined; this.img.removeAttribute('src'); }

  /** Größe, Punkte oder Bild haben sich geändert: Netz neu berechnen und Zeichnen starten */
  private fit() {
    const pts = this.getAttribute('pts'), w = this.img.naturalWidth, h = this.img.naturalHeight;
    this.classList.toggle('front', !!pts);
    clearInterval(this.ticker); this.ticker = undefined;
    if (!pts) return;
    const side = Math.floor(Math.min(this.clientWidth, this.clientHeight)), px = Math.min(900, Math.round(side * devicePixelRatio));
    this.canvas.style.width = this.canvas.style.height = `${side}px`;
    if (this.canvas.width !== px) this.canvas.width = this.canvas.height = px;
    if (!w || !px) return;
    this.tris = mesh((JSON.parse(pts) as Pt[]).map(([x, y]) => [x * w, y * h]));
    this.paint();
    this.ticker = setInterval(() => this.paint(), 85);   // OpenDarts schickt höchstens 12 Bilder pro Sekunde
  }
  private paint() {
    const c = this.canvas.getContext('2d');
    if (!c || !this.img.naturalWidth) return;
    const s = this.canvas.width / VIEW;
    for (const { at, m } of this.tris) {
      c.save();
      c.setTransform(s, 0, 0, s, 0, 0);
      c.beginPath(); at.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); c.clip();
      c.transform(...m);
      c.drawImage(this.img, 0, 0);
      c.restore();
    }
  }
}
customElements.define('board-live', BoardLive);
