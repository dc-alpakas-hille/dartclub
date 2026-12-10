import { emblem } from './emblem';
import { html, nothing, render } from 'lit-html';
import { whoami } from '../data/auth';
import { configured } from '../data/supabase';
import { S, flush, loadAll, me, realtime, restore, setToastHook, subscribe, syncLiga } from '../data/store';
import { ligenView } from './views/ligen';
import { U, setRerender, toast } from './core';
import { kaderView } from './views/kader';
import { kontoView } from './views/konto';
import { changePinView, loginView } from './views/login';
import { afterStatRender, statistikView } from './views/statistik';
import { termineView } from './views/termine';
import { trainingView } from './views/training';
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

let phase: 'start' | 'login' | 'app' | 'unconfigured' = configured ? 'start' : 'unconfigured';

function shell() {
  const v = route(), m = me(), loggedIn = phase === 'app';
  const who = m ? m.name : S.who?.device ? S.who.device : '';
  let body: unknown;
  if (phase === 'unconfigured') body = html`<section class="card login"><h2>Noch nicht eingerichtet</h2><p>Die Verbindung zur Datenbank fehlt. Siehe Einrichtungsanleitung (VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY).</p></section>`;
  else if (phase === 'start') body = html`<p class="mut">Lade …</p>`;
  else if (phase === 'login') body = loginView(boot);
  else if (m?.mustChange) body = changePinView(undefined, boot);
  else body = VIEWS[v]();
  // Spielansicht am Handy: kompakter, damit Anzeige und Tastenfeld ohne Scrollen passen
  applyTheme();
  document.documentElement.classList.toggle('ingame', loggedIn && v === 'training' && !!S.cur && !U.result);
  return html`<header class="top"><div class="wrap">
      <div class="brand">${logo}<div><h1>DC Alpakas Hille</h1><span>Vereins-App</span></div></div>
      ${loggedIn ? html`<a class="who" href="#konto">${who || 'Konto'}</a>` : nothing}</div>
    ${loggedIn && !m?.mustChange ? html`<nav class="wrap tabs">${TABS.map(([k, l]) => html`<a href="#${k}" class=${v === k ? 'on' : ''}>${l}${k === 'training' && S.cur ? html`<i class="live" aria-label="Spiel läuft"></i>` : nothing}${k === 'live' && S.live.length ? html`<b class="lcount">${S.live.length}</b>` : nothing}</a>`)}</nav>` : nothing}
    </header>
    ${__MOCK__ ? html`<div class="demo">Vorschau mit Beispieldaten, nichts wird an einen Server geschickt · Vereinscode ALPAKA · PIN 1234</div>` : nothing}
    ${loggedIn && (!S.online || S.pending) ? html`<div class="demo">${S.online ? `${S.pending} Änderungen werden hochgeladen …` : `Offline${S.pending ? ` · ${S.pending} Änderungen warten` : ''} · alles wird später hochgeladen`}</div>` : nothing}
    <main class="wrap ${phase === 'app' && (v === 'ligen' || (v === 'statistik' && U.vs?.on)) ? 'wide' : ''}" id="view">${body}</main>`;
}

function draw() {
  render(shell(), document.getElementById('app')!);
  if (phase === 'app' && route() === 'statistik') afterStatRender();
}

/** Start und jeder Wechsel der Anmeldung */
export async function boot() {
  if (!configured) { phase = 'unconfigured'; draw(); return; }
  const who = await whoami();
  if (!who) { phase = 'login'; S.who = null; draw(); return; }
  S.who = who; phase = 'app'; draw();
  try { await loadAll(); } catch (e) { if (navigator.onLine) toast('Laden fehlgeschlagen: ' + (e as Error).message); }
  realtime(); void flush(); void autoSync();
}

/** 3K-Abgleich im Hintergrund; der erste große Abgleich läuft in mehreren Etappen */
async function autoSync() {
  for (let i = 0; i < 20; i++) {
    const r = await syncLiga().catch(() => null);
    if (!r || !r.partial) break;
  }
}

export async function start() {
  setRerender(draw);
  setToastHook(toast);
  subscribe(draw);
  addEventListener('hashchange', () => { scrollTo(0, 0); draw(); });
  await restore();
  if (S.who && configured) { phase = 'app'; draw(); }   // sofort aus dem Gerätespeicher anzeigen
  await boot();
  void U;
}
