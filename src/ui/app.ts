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

const TABS: [string, string][] = [['termine', 'Termine'], ['training', 'Training'], ['turniere', 'Turniere'], ['ligen', 'Ligen'], ['statistik', 'Statistik'], ['kader', 'Kader']];
const VIEWS: Record<string, () => unknown> = {
  termine: termineView, training: trainingView, turniere: turniereView, ligen: ligenView, statistik: statistikView, kader: kaderView,
  konto: () => kontoView(boot),
};
const route = () => { const h = location.hash.slice(1); return VIEWS[h] ? h : 'termine'; };

const logo = html`<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#111"/><circle cx="20" cy="20" r="15" fill="#e9e2cf"/>
  <path d="M20 20 L20 5 A15 15 0 0 1 30.6 9.4Z M20 20 L35 20 A15 15 0 0 1 30.6 30.6Z M20 20 L20 35 A15 15 0 0 1 9.4 30.6Z M20 20 L5 20 A15 15 0 0 1 9.4 9.4Z" fill="#1a1a1a"/>
  <circle cx="20" cy="20" r="15" fill="none" stroke="#c62828" stroke-width="2.4"/><circle cx="20" cy="20" r="9.5" fill="none" stroke="#16803f" stroke-width="2"/>
  <circle cx="20" cy="20" r="3.4" fill="#16803f"/><circle cx="20" cy="20" r="1.6" fill="#c62828"/></svg>`;

let phase: 'start' | 'login' | 'app' | 'unconfigured' = configured ? 'start' : 'unconfigured';

function shell() {
  const v = route(), m = me(), loggedIn = phase === 'app';
  const who = m ? m.name : S.who?.device ? S.who.device : '';
  let body: unknown;
  if (phase === 'unconfigured') body = html`<section class="card login"><h2>Noch nicht eingerichtet</h2><p>Die Verbindung zur Datenbank fehlt. Siehe Einrichtungsanleitung (VITE_SUPABASE_URL und VITE_SUPABASE_ANON_KEY).</p></section>`;
  else if (phase === 'start') body = html`<p class="mut">Lade …</p>`;
  else if (phase === 'login') body = loginView(boot);
  else if (m?.mustChange) body = changePinView();
  else body = VIEWS[v]();
  return html`<header class="top"><div class="wrap">
      <div class="brand">${logo}<div><h1>DC Alpakas Hille</h1><span>Vereins-App</span></div></div>
      ${loggedIn ? html`<a class="who" href="#konto">${who || 'Konto'}</a>` : nothing}</div>
    ${loggedIn && !m?.mustChange ? html`<nav class="wrap tabs">${TABS.map(([k, l]) => html`<a href="#${k}" class=${v === k ? 'on' : ''}>${l}${k === 'training' && S.cur ? html`<i class="live" aria-label="Spiel läuft"></i>` : nothing}</a>`)}</nav>` : nothing}
    </header>
    ${__MOCK__ ? html`<div class="demo">Vorschau mit Beispieldaten, nichts wird an einen Server geschickt · Vereinscode ALPAKA · PIN 1234</div>` : nothing}
    ${loggedIn && (!S.online || S.pending) ? html`<div class="demo">${S.online ? `${S.pending} Änderungen werden hochgeladen …` : `Offline${S.pending ? ` · ${S.pending} Änderungen warten` : ''} · alles wird später hochgeladen`}</div>` : nothing}
    <main class="wrap ${phase === 'app' && v === 'ligen' ? 'wide' : ''}" id="view">${body}</main>`;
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
