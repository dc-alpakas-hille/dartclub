import type { BoardState } from '../domain/board';

/** Verbindung zu OpenDarts auf demselben Rechner (Dart-Erkennung per Kamera). Liest die Würfe und drückt auf Wunsch „Start“; je Gerät einschaltbar. */
const URL_ = 'ws://localhost:8420/api/live';
export const BOARD_UI = 'http://localhost:8420';
const KEY = 'dartclub.board', OPTS = 'dartclub.board.opts';

export type BoardLink = 'off' | 'connecting' | 'ready' | 'paused' | 'camera' | 'offline';
export const board: { on: boolean; link: BoardLink; last: BoardState | null } = {
  on: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(), link: 'off', last: null,
};

/** Zusätze im Board-Modus, je Gerät */
export interface BoardOpts { auto: boolean; cam: boolean; voice: boolean }
export const boardOpts: BoardOpts = { auto: true, cam: true, voice: true };
try { Object.assign(boardOpts, JSON.parse(localStorage.getItem(OPTS) ?? '{}')); } catch { /* Standard behalten */ }
export function setBoardOpt(k: keyof BoardOpts, on: boolean) {
  boardOpts[k] = on;
  try { localStorage.setItem(OPTS, JSON.stringify(boardOpts)); } catch { /* gilt nur für diese Sitzung */ }
}

let ws: WebSocket | null = null, timer: ReturnType<typeof setTimeout> | undefined, wait = 2000;
let onState: (s: BoardState) => void = () => {}, onLink: () => void = () => {};
const link = (l: BoardLink) => { if (board.link !== l) { board.link = l; onLink(); } };

// ---- „Start“ in OpenDarts drücken
const START_WAIT = 25000;
/** läuft gerade ein Start (Kameras öffnen dauert einige Sekunden), hat der letzte nicht geklappt? */
export const starting = { on: false, failed: false };
let wantUntil = 0, startTimer: ReturnType<typeof setTimeout> | undefined;
const startDone = (failed: boolean) => { clearTimeout(startTimer); starting.on = false; starting.failed = failed; };

/** Angehalten, oder der letzte Start ist an den Kameras gescheitert (z. B. weil Autodarts sie noch hatte) */
export const canStart = () => board.last?.status === 'stopped' || (board.last?.status === 'camera_error' && board.last.running === false);

/** OpenDarts starten. Das Board muss leer sein: steckende Darts gälten sonst als leeres Board. */
export function startDetection() {
  if (starting.on || !canStart()) return;
  wantUntil = 0; starting.on = true; starting.failed = false;
  startTimer = setTimeout(() => { startDone(true); onLink(); }, START_WAIT);
  // no-cors: Die Antwort ist nicht lesbar, ob es geklappt hat, meldet die Verbindung
  fetch(`${BOARD_UI}/api/start`, { method: 'POST', mode: 'no-cors' }).catch(() => { startDone(true); onLink(); });
  onLink();
}
/** Beim Spielstart: starten, falls angehalten. Kurz gemerkt, falls die Verbindung gerade erst aufgebaut wird. */
export function autoStart() {
  if (!board.on || !boardOpts.auto) return;
  wantUntil = Date.now() + 15000;
  startDetection();
}

function retry() {
  clearTimeout(timer);
  if (!board.on) return;
  timer = setTimeout(open, wait);
  wait = Math.min(15000, wait * 1.5);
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
    if (m?.type !== 'state' || !Array.isArray(m.darts)) return;
    wait = 2000; board.last = m;
    if (m.status !== 'stopped' && m.status !== 'connecting') startDone(false);
    try { onState(m); } catch (err) { console.error(err); }   // Fehler am Board dürfen das Zählen nicht stören
    link(m.status === 'throw' || m.status === 'takeout' ? 'ready' : m.status === 'camera_error' ? 'camera' : m.status === 'connecting' ? 'connecting' : 'paused');
    if (wantUntil > Date.now()) startDetection();
  };
  s.onclose = () => { if (ws !== s) return; ws = null; board.last = null; if (board.on) link('offline'); retry(); };
}

export function setBoard(on: boolean) {
  board.on = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* privates Fenster: gilt nur für diese Sitzung */ }
  clearTimeout(timer); wait = 2000; wantUntil = 0; startDone(false);
  if (on) { open(); return; }
  const s = ws; ws = null; board.last = null; s?.close(); link('off');
}

/** Beim Start der App: Empfänger anmelden und verbinden, falls auf diesem Gerät eingeschaltet */
export function startBoard(state: typeof onState, changed: typeof onLink) {
  onState = state; onLink = changed;
  open();
}
