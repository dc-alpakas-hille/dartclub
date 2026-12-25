import type { BoardState } from '../domain/board';

/** Verbindung zu OpenDarts auf demselben Rechner (Dart-Erkennung per Kamera). Nur Lesen, je Gerät einschaltbar. */
const URL_ = 'ws://localhost:8420/api/live';
export const BOARD_UI = 'http://localhost:8420';
const KEY = 'dartclub.board';

export type BoardLink = 'off' | 'connecting' | 'ready' | 'paused' | 'camera' | 'offline';
export const board: { on: boolean; link: BoardLink; last: BoardState | null } = {
  on: (() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } })(), link: 'off', last: null,
};

let ws: WebSocket | null = null, timer: ReturnType<typeof setTimeout> | undefined, wait = 2000;
let onState: (s: BoardState) => void = () => {}, onLink: () => void = () => {};
const link = (l: BoardLink) => { if (board.link !== l) { board.link = l; onLink(); } };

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
    try { onState(m); } catch (err) { console.error(err); }   // Fehler am Board dürfen das Zählen nicht stören
    link(m.status === 'throw' || m.status === 'takeout' ? 'ready' : m.status === 'camera_error' ? 'camera' : m.status === 'connecting' ? 'connecting' : 'paused');
  };
  s.onclose = () => { if (ws !== s) return; ws = null; board.last = null; if (board.on) link('offline'); retry(); };
}

export function setBoard(on: boolean) {
  board.on = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* privates Fenster: gilt nur für diese Sitzung */ }
  clearTimeout(timer); wait = 2000;
  if (on) { open(); return; }
  const s = ws; ws = null; board.last = null; s?.close(); link('off');
}

/** Beim Start der App: Empfänger anmelden und verbinden, falls auf diesem Gerät eingeschaltet */
export function startBoard(state: typeof onState, changed: typeof onLink) {
  onState = state; onLink = changed;
  open();
}
