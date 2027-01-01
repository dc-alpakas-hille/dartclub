import type { BoardState } from '../domain/board';
import type { VoiceLang } from '../lib/voice';

/** Verbindung zu OpenDarts auf demselben Rechner (Dart-Erkennung per Kamera). Liest die Würfe und drückt auf Wunsch „Start“; je Gerät einschaltbar. */
const URL_ = 'ws://localhost:8420/api/live';
export const BOARD_UI = 'http://localhost:8420';
const KEY = 'dartclub.board', OPTS = 'dartclub.board.opts', VOICE_KEY = 'dartclub.board.voice';

export type BoardLink = 'off' | 'connecting' | 'ready' | 'paused' | 'camera' | 'offline';
/** Einstich eines Darts in mm ab Bullmitte (x nach rechts, y nach oben) */
export interface Spot { visit: string | null; i: number; x: number; y: number }
export const board: { on: boolean; link: BoardLink; last: BoardState | null; photo: string; spots: Spot[] } = {
  on: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(), link: 'off', last: null, photo: '', spots: [],
};

/** Zusätze im Board-Modus, je Gerät */
export interface BoardOpts { auto: boolean; view: boolean; voice: boolean }
/** Gemerkte Sprache der Ansage, je Gerät */
export let voiceLang: VoiceLang = 'de';
try { if (localStorage.getItem(VOICE_KEY) === 'en') voiceLang = 'en'; } catch { /* Standard behalten */ }
export function setVoiceLang(l: VoiceLang) {
  voiceLang = l;
  try { localStorage.setItem(VOICE_KEY, l); } catch { /* gilt nur für diese Sitzung */ }
}
export const boardOpts: BoardOpts = { auto: true, view: true, voice: true };
try { Object.assign(boardOpts, JSON.parse(localStorage.getItem(OPTS) ?? '{}')); } catch { /* Standard behalten */ }
export function setBoardOpt(k: keyof BoardOpts, on: boolean) {
  boardOpts[k] = on;
  if (k === 'view' && on && board.link === 'ready') loadPhoto(0);
  try { localStorage.setItem(OPTS, JSON.stringify(boardOpts)); } catch { /* gilt nur für diese Sitzung */ }
}

let ws: WebSocket | null = null, timer: ReturnType<typeof setTimeout> | undefined, wait = 2000;
let onState: (s: BoardState) => void = () => {}, onLink: () => void = () => {};
const link = (l: BoardLink) => { if (board.link !== l) { board.link = l; onLink(); } };

// ---- „Start“ in OpenDarts drücken
const START_WAIT = 25000;
/** läuft gerade ein Start (Kameras öffnen dauert einige Sekunden), hat der letzte nicht geklappt? */
export const starting = { on: false, failed: false };
let startTimer: ReturnType<typeof setTimeout> | undefined;
const startDone = (failed: boolean) => { clearTimeout(startTimer); starting.on = false; starting.failed = failed; };

/** Angehalten, oder der letzte Start ist an den Kameras gescheitert (z. B. weil Autodarts sie noch hatte) */
export const canStart = () => board.last?.status === 'stopped' || (board.last?.status === 'camera_error' && board.last.running === false);

/** OpenDarts starten. Das Board muss leer sein: steckende Darts gälten sonst als leeres Board. */
export function startDetection() {
  if (starting.on || !canStart()) return;
  starting.on = true; starting.failed = false;
  startTimer = setTimeout(() => { startDone(true); onLink(); }, START_WAIT);
  // no-cors: Die Antwort ist nicht lesbar, ob es geklappt hat, meldet die Verbindung
  fetch(`${BOARD_UI}/api/start`, { method: 'POST', mode: 'no-cors' }).catch(() => { startDone(true); onLink(); });
  onLink();
}
/** „Reset“ in OpenDarts: das Board, wie es jetzt aussieht, gilt als leer. Hilft, wenn das Ziehen nicht erkannt wurde. */
export function resetDetection() {
  fetch(`${BOARD_UI}/api/reset`, { method: 'POST', mode: 'no-cors' }).catch(() => {});
}

// ---- Ansicht von vorne: Foto des leeren Boards, das OpenDarts nach dem Start und nach dem Ziehen neu berechnet.
// Dient als Ansicht, solange das Live-Bild (src/ui/boardlive.ts) nicht eingerichtet ist.
let photoTimer: ReturnType<typeof setTimeout> | undefined;
function loadPhoto(delay: number, tries = 5) {
  clearTimeout(photoTimer);
  if (!boardOpts.view) return;
  photoTimer = setTimeout(() => {
    const u = `${BOARD_UI}/api/board/photo?t=${Date.now()}`, img = new Image();
    img.onload = () => { board.photo = u; onLink(); };
    img.onerror = () => { if (!board.photo && tries > 1 && board.link === 'ready') loadPhoto(3000, tries - 1); };   // kurz nach dem Start gibt es noch keins
    img.src = u;
  }, delay);
}

function retry() {
  clearTimeout(timer);
  if (!board.on) return;
  timer = setTimeout(open, wait);
  wait = Math.min(15000, wait * 1.5);
}

/** Wurfmeldung mit Einstichstelle; kommt kurz vor dem neuen Stand, die Punkte zählen nur von dort */
interface Throw { visit_id?: string | null; visit_index?: number; board_xy_mm?: number[] | null }
function spot(t: Throw) {
  const [x, y] = t.board_xy_mm ?? [], visit = t.visit_id ?? null, i = t.visit_index ?? -1;
  if (typeof x !== 'number' || typeof y !== 'number' || i < 0) return;
  board.spots = [...board.spots.filter(s => s.visit === visit && s.i !== i), { visit, i, x, y }];
}

function open() {
  if (!board.on || ws) return;
  if (board.link === 'off') link('connecting');
  let s: WebSocket;
  try { s = new WebSocket(URL_); } catch { link('offline'); return retry(); }   // Browser verbietet die Verbindung
  ws = s;
  s.onmessage = e => {
    if (ws !== s) return;
    let m: BoardState;
    try { m = JSON.parse(e.data as string); } catch { return; }
    if ((m as { type?: string } | null)?.type === 'THROW_DETECTED') return spot(m as unknown as Throw);
    if (m?.type !== 'state' || !Array.isArray(m.darts)) return;
    for (const t of board.spots) if (t.visit === m.visit && m.darts[t.i]) m.darts[t.i].xy = [Math.round(t.x), Math.round(t.y)];
    wait = 2000; board.last = m;
    if (m.event === 'visit_complete' || m.event === 'manual_reset') { board.spots = []; loadPhoto(1500); }
    if (m.status !== 'stopped' && m.status !== 'connecting') startDone(false);
    try { onState(m); } catch (err) { console.error(err); }   // Fehler am Board dürfen das Zählen nicht stören
    link(m.status === 'throw' || m.status === 'takeout' ? 'ready' : m.status === 'camera_error' ? 'camera' : m.status === 'connecting' ? 'connecting' : 'paused');
    if (board.link === 'ready' && !board.photo && !photoTimer) loadPhoto(500);
  };
  s.onclose = () => { if (ws !== s) return; ws = null; board.last = null; board.spots = []; board.photo = ''; clearTimeout(photoTimer); photoTimer = undefined; if (board.on) link('offline'); retry(); };
}

export function setBoard(on: boolean) {
  board.on = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* privates Fenster: gilt nur für diese Sitzung */ }
  clearTimeout(timer); wait = 2000; startDone(false);
  if (on) { open(); return; }
  const s = ws; ws = null; board.last = null; board.spots = []; board.photo = ''; clearTimeout(photoTimer); photoTimer = undefined; s?.close(); link('off');
}

/** Beim Start der App: Empfänger anmelden und verbinden, falls auf diesem Gerät eingeschaltet */
export function startBoard(state: typeof onState, changed: typeof onLink) {
  onState = state; onLink = changed;
  open();
}
