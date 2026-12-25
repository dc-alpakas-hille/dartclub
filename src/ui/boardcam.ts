import { BOARD_UI } from '../data/board';

const CAMS = 3, KEY = 'dartclub.board.cam';

/**
 * Live-Bild der Board-Kameras aus OpenDarts. Eigenes Element, damit die Verbindungen beim Neuzeichnen stehen bleiben
 * und beim Verlassen sicher enden (Browser lassen nur wenige gleichzeitig zu, die OpenDarts-Seite braucht auch welche).
 * Antippen zeigt eine Kamera groß, nochmal antippen wieder alle.
 */
class BoardCams extends HTMLElement {
  private big = -1;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private vis = () => (document.hidden ? this.stop() : this.play());

  connectedCallback() {
    try { this.big = Number(localStorage.getItem(KEY) ?? -1); } catch { /* egal */ }
    if (!(this.big >= 0 && this.big < CAMS)) this.big = -1;
    if (!this.children.length) for (let i = 0; i < CAMS; i++) {
      const b = document.createElement('button'), img = document.createElement('img');
      b.type = 'button'; b.title = `Kamera ${i + 1}: antippen zum Vergrößern oder Verkleinern`;
      img.alt = `Kamera ${i + 1}`;
      img.onload = () => { b.hidden = false; };
      img.onerror = () => { if (!img.getAttribute('src')) return; b.hidden = true; this.later(i); };
      b.onclick = () => this.pick(this.big === i ? -1 : i);
      b.append(img); this.append(b);
    }
    document.addEventListener('visibilitychange', this.vis);
    this.pick(this.big);
  }
  disconnectedCallback() { document.removeEventListener('visibilitychange', this.vis); this.stop(); }

  private pick(i: number) {
    this.big = i;
    try { localStorage.setItem(KEY, String(i)); } catch { /* egal */ }
    this.classList.toggle('one', i >= 0);
    [...this.children].forEach((b, k) => b.classList.toggle('off', i >= 0 && k !== i));
    this.play();
  }
  private img(i: number) { return this.children[i].firstElementChild as HTMLImageElement; }
  private play() {
    if (document.hidden || !this.isConnected) return;
    for (let i = 0; i < CAMS; i++) {
      const img = this.img(i), want = this.big < 0 || this.big === i;
      if (!want) img.removeAttribute('src');
      else if (!img.getAttribute('src')) img.src = `${BOARD_UI}/api/cameras/${i}/stream.mjpg?t=${Date.now()}`;
    }
  }
  /** Kein Bild (Kamera fehlt oder startet noch): später nochmal */
  private later(i: number) {
    const t = setTimeout(() => { this.timers.delete(t); this.img(i).removeAttribute('src'); this.play(); }, 5000);
    this.timers.add(t);
  }
  private stop() {
    this.timers.forEach(clearTimeout); this.timers.clear();
    for (let i = 0; i < this.children.length; i++) this.img(i).removeAttribute('src');
  }
}
customElements.define('board-cams', BoardCams);
