import { emblem } from './emblem';
import { html, nothing, render } from 'lit-html';
import { whoami } from '../data/auth';
import { configured } from '../data/supabase';
import { S, autoAutodarts, flush, loadAll, loadViewer, me, realtime, restore, setToastHook, subscribe, syncLiga } from '../data/store';
import { ligenView } from './views/ligen';
import { U, setRerender, toast } from './core';
import { kaderView } from './views/kader';
import { kontoView } from './views/konto';
import { changePinView, loginView } from './views/login';
import { afterStatRender, statistikView } from './views/statistik';
import { termineView } from './views/termine';
import { trainingView, onBoard } from './views/training';
import { startBoard } from '../data/board';
import { turniereView } from './views/turniere';
import { liveView } from './views/live';
import { applyTheme } from './theme';

const TABS: [string, string][] = [['termine', 'Termine'], ['training', 'Training'], ['turniere', 'Turniere'], ['live', 'Live'], ['ligen', 'Ligen'], ['statistik', 'Statistik'], ['kader', 'Kader']];
const VIEWS: Record<string, () => unknown> = {
  termine: termineView, training: trainingView, turniere: turniereView, live: liveView, ligen: ligenView, statistik: statistikView, kader: kaderView,
  konto: () => kontoView(boot),
};
const route = () => { const h = location.hash.slice(1); return VIEWS[h] ? h : 'termine'; };

const logo = emblem();

let phase: 'start' | 'login' | 'app' | 'viewer' | 'unconfigured' = configured ? 'start' : 'unconfigured';

function shell() {
  const v = route(), m = me(), loggedIn = phase === 'app';
  const who = m ? m.name : S.who?.device ? S.who.device : '';
  let body: unknown;
  if (phase === 'unconfigured') body = html`<section class="card login"><h2>Noch nicht eingerichtet</h2><p>Die Verbindung zur Datenbank fehlt. Siehe Einrichtungsanleitung (VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY).</p></section>`;
  else if (phase === 'start') body = html`<p class="mut">Lade …</p>`;
  else if (phase === 'login') body = loginView(boot);
  else if (phase === 'viewer') body = viewerBody();
  else if (m?.mustChange) body = changePinView(undefined, boot);
  else body = VIEWS[v]();
  // Spielansicht am Handy: kompakter, damit Anzeige und Tastenfeld ohne Scrollen passen
  applyTheme(phase === 'viewer');
  document.documentElement.classList.toggle('tv', phase === 'viewer');
  const tourGame = !!S.cur?.tournament;
  document.documentElement.classList.toggle('ingame', loggedIn && (v === 'training' || (v === 'turniere' && tourGame)) && !!S.cur && !U.result);
  return html`<header class="top"><div class="wrap">
      <div class="brand">${logo}<div><h1>DC Alpakas Hille</h1><span>Vereins-App</span></div></div>
      ${loggedIn ? html`<a class="who" href="#konto">${who || 'Konto'}</a>` : phase === 'viewer' ? html`<span class="who">Zuschauer</span>` : nothing}</div>
    ${loggedIn && !m?.mustChange ? html`<nav class="wrap tabs">${TABS.map(([k, l]) => html`<a href="#${k}" class=${v === k ? 'on' : ''}>${l}${S.cur && k === (tourGame ? 'turniere' : 'training') ? html`<i class="live" aria-label="Spiel läuft"></i>` : nothing}${k === 'live' && S.live.length ? html`<b class="lcount">${S.live.length}</b>` : nothing}</a>`)}</nav>` : nothing}
    </header>
    ${__MOCK__ ? html`<div class="demo">Vorschau mit Beispieldaten, nichts wird an einen Server geschickt · Vereinscode ALPAKA · PIN 1234</div>` : nothing}
    ${loggedIn && S.authErr ? html`<div class="demo">Anmeldung abgelaufen · ${S.pending} Änderungen sind sicher auf dem Gerät gespeichert · <button class="lnk" @click=${() => location.reload()}>Neu laden und anmelden</button></div>` : nothing}
    ${loggedIn && !S.authErr && (!S.online || S.pending) ? html`<div class="demo">${S.online ? `${S.pending} Änderungen werden hochgeladen …` : `Offline${S.pending ? ` · ${S.pending} Änderungen warten` : ''} · alles wird später hochgeladen`}</div>` : nothing}
    <main class="wrap ${phase === 'app' && (v === 'ligen' || (v === 'statistik' && U.vs?.on)) ? 'wide' : ''}" id="view">${body}</main>`;
}

/** Kennzahl-Kacheln: Länge des Werts merken, damit lange Werte (z. B. „191 / 41 / 14“) kleiner gesetzt werden und in die Kachel passen */
function fitKpis() {
  for (const el of document.querySelectorAll<HTMLElement>('.kpi .num')) {
    const n = String(el.textContent ?? '').trim().length;
    if (el.dataset.len !== String(n)) { el.dataset.len = String(n); el.style.setProperty('--len', String(Math.max(n, 5))); }
  }
}

function draw() {
  const root = document.getElementById('app')!;
  try { render(shell(), root); }
  catch (e) {
    // Anzeige-Fehler: Daten und laufendes Spiel bleiben gespeichert, nur diese Ansicht ist kaputt
    console.error(e);
    root.replaceChildren();
    render(html`<section class="card login"><h2>Da ist etwas schiefgelaufen</h2>
      <p>Keine Sorge: Spielstand und Ergebnisse sind auf dem Gerät gespeichert.</p>
      <p class="mut small">${String((e as Error)?.message ?? e)}</p>
      <p><button @click=${() => { location.hash = '#training'; draw(); }}>Zum Spiel</button> <button @click=${() => location.reload()}>Neu laden</button></p></section>`, root);
    return;
  }
  fitKpis();
  if (phase === 'app' && route() === 'statistik') afterStatRender();
}

/** Start und jeder Wechsel der Anmeldung */
export async function boot() {
  if (!configured) { phase = 'unconfigured'; draw(); return; }
  const who = await whoami();
  if (!who && viewer.token) { S.who = null; startViewer(); return; }
  if (!who) { phase = 'login'; S.who = null; draw(); return; }
  S.who = who; phase = 'app'; draw();
  try { await loadAll(); } catch (e) { if (navigator.onLine) toast('Laden fehlgeschlagen: ' + (e as Error).message); }
  realtime(); void flush(); void autoSync(); void autoAutodarts();
}

/** 3K-Abgleich im Hintergrund; der erste große Abgleich läuft in mehreren Etappen */
async function autoSync() {
  for (let i = 0; i < 20; i++) {
    const r = await syncLiga().catch(() => null);
    if (!r || !r.partial) break;
  }
}

// ------------------------------------------------------------------ Zuschauer-Modus (Link mit Vereins-Token, ohne Anmeldung)
const VKEY = 'dc.viewer';
const viewer = { token: (() => { try { return localStorage.getItem(VKEY); } catch { return null; } })(), err: '', timer: 0 as unknown as ReturnType<typeof setInterval>, lock: null as WakeLockSentinel | null };
/** #tv=<token> in der Adresse merkt sich das Gerät als Zuschauer-Bildschirm */
function takeViewerLink() {
  const m = location.hash.match(/^#tv=([A-Za-z0-9]+)/);
  if (!m) return;
  viewer.token = m[1];
  try { localStorage.setItem(VKEY, m[1]); } catch { /* privates Fenster: gilt nur für diese Sitzung */ }
  history.replaceState(null, '', location.pathname + '#live');
}
async function pollViewer() {
  try { await loadViewer(viewer.token!); viewer.err = ''; }
  catch (e) { viewer.err = (e as Error).message; }
  draw();
}
function startViewer() {
  phase = 'viewer'; draw();
  void pollViewer();
  clearInterval(viewer.timer);
  viewer.timer = setInterval(() => { if (!document.hidden) void pollViewer(); }, 3000);
  // Bildschirm nicht abschalten (Fernseher, Tablet an der Wand)
  const lock = () => { if (document.visibilityState === 'visible' && 'wakeLock' in navigator) navigator.wakeLock.request('screen').then(l => { viewer.lock = l; }).catch(() => {}); };
  lock(); document.addEventListener('visibilitychange', lock);
}
function stopViewer() {
  clearInterval(viewer.timer); void viewer.lock?.release().catch(() => {});
  viewer.token = null; viewer.err = '';
  try { localStorage.removeItem(VKEY); } catch { /* egal */ }
  S.live = []; S.players = []; S.tournaments = [];
  location.hash = ''; void boot();
}
function viewerBody() {
  return html`${viewer.err ? html`<p class="card">${viewer.err}. Bitte den aktuellen Zuschauer-Link vom Admin verwenden.</p>` : liveView()}
    <p class="mut small vend">Zuschauer-Ansicht ohne Anmeldung · aktualisiert alle 3 Sekunden · <button class="lnk" @click=${stopViewer}>Beenden und anmelden</button></p>`;
}

export async function start() {
  setRerender(draw);
  setToastHook(toast);
  subscribe(draw);
  addEventListener('hashchange', () => { scrollTo(0, 0); draw(); });
  takeViewerLink();
  await restore();
  if (S.who && configured) { phase = 'app'; draw(); }   // sofort aus dem Gerätespeicher anzeigen
  startBoard(onBoard, draw);
  await boot();
  void U;
}
