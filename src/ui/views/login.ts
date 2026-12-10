import { html, nothing } from 'lit-html';
import { clubCode, loginNames, logout, pinLogin, setClubCode } from '../../data/auth';
import { redeemViewerCode, setPin } from '../../data/store';
import { U, choose, pinPad, prompt, rerender, toast } from '../core';
import { emblem } from '../emblem';

export interface LoginState { names: { id: string; name: string }[] | null; loading: boolean; error: string; busy: boolean }
const L = (): LoginState => (U.login ??= { names: null, loading: false, error: '', busy: false });

async function loadNames() {
  const s = L();
  s.loading = true; s.error = ''; rerender();
  try { s.names = await loginNames(clubCode()); }
  catch (e) {
    s.error = (e as Error).message;
    if (/Vereinscode/.test(s.error)) setClubCode('');
  }
  s.loading = false; rerender();
}

export function loginView(onDone: () => void) {
  const s = L(), code = clubCode();
  if (!code) {
    const submit = (e: Event) => {
      e.preventDefault();
      const v = (document.getElementById('code') as HTMLInputElement).value.trim();
      if (!v) return;
      setClubCode(v); s.names = null; void loadNames();
    };
    return html`<section class="card login">${emblem('crest')}<div class="est"><span>EST</span><span>2017</span></div>
      <h2>Willkommen</h2>
      <p>Gib einmalig den Vereinscode ein. Du bekommst ihn vom Vorstand.</p>
      ${s.error ? html`<p class="down">${s.error}</p>` : nothing}
      <form @submit=${submit}><input type="text" id="code" autocomplete="off" autocapitalize="characters" placeholder="Vereinscode">
      <div class="rs" style="margin-top:12px"><button class="pri">Weiter</button></div></form>
      <div class="rs" style="margin-top:16px"><button type="button" @click=${watch}>Nur zuschauen (Fernseher)</button></div></section>`;
  }
  if (!s.names && !s.loading && !s.error) void loadNames();
  const pick = async (p: { id: string; name: string }) => {
    const pin = await pinPad(`PIN für ${p.name}`);
    if (!pin) return;
    s.busy = true; rerender();
    try { await pinLogin(p.id, pin); U.login = null; onDone(); }
    catch (e) { const m = (e as Error).message; toast(m === 'PIN falsch' ? 'PIN falsch. Vergessen? Ein Admin kann sie zurücksetzen.' : m); }
    s.busy = false; rerender();
  };
  return html`<section class="login">
    <div class="head"><h2>Wer bist du?</h2>
      <button class="lnk" @click=${() => { setClubCode(''); U.login = null; rerender(); }}>Vereinscode ändern</button></div>
    ${s.loading ? html`<p class="mut">Lade Spieler …</p>` : nothing}
    ${s.error ? html`<p class="down">${s.error}</p><button @click=${loadNames}>Nochmal versuchen</button>` : nothing}
    ${s.busy ? html`<p class="mut">Anmeldung läuft …</p>` : nothing}
    <div class="pgrid">${(s.names ?? []).map(p => html`<button ?disabled=${s.busy} @click=${() => pick(p)}>${p.name}</button>`)}</div>
    <div class="rs"><button class="lnk" @click=${forgot}>PIN vergessen?</button></div>
    <p class="mut small">Vereinstablets richtet ein Admin unter „Konto“ als Vereinsgerät ein.</p>
    <div class="rs"><button class="lnk" @click=${watch}>Nur zuschauen (Fernseher)</button></div></section>`;
}

/** Zuschauer-Bildschirm: 6-stelligen Code eintippen, das Gerät merkt sich danach den Zuschauer-Link */
async function watch() {
  const c = await prompt('Nur zuschauen', 'Zeigt laufende Spiele ohne Anmeldung, z. B. auf dem Fernseher. Den 6-stelligen Zuschauer-Code findet ein Admin in der App unter „Konto“.', 'Zuschauer-Code');
  if (!c) return;
  try {
    const t = await redeemViewerCode(c.replace(/\D/g, ''));
    location.replace(location.pathname + '#tv=' + t); location.reload();
  } catch (e) { toast((e as Error).message); }
}

/** Ohne E-Mail gibt es keine Selbst-Zurücksetzung: ein Admin setzt die PIN auf 1234 zurück */
const forgot = () => choose('PIN vergessen?',
  'Sag einem Admin oder dem Vorstand Bescheid. Er setzt deine PIN im Kader auf 1234 zurück (Kader → Bearbeiten → „PIN auf 1234 zurücksetzen“). Danach meldest du dich mit 1234 an und legst gleich eine neue PIN fest.',
  [{ v: 'ok', l: 'Verstanden', cls: 'pri' }]);

/** Beim ersten Anmelden muss die Start-PIN ersetzt werden */
export function changePinView(onDone?: () => void, onLogout?: () => void) {
  const go = async () => {
    const a = await pinPad('Neue PIN wählen', 'Vier Ziffern, die du dir merken kannst.');
    if (!a) return;
    const b = await pinPad('Neue PIN wiederholen');
    if (a !== b) { toast('Die beiden PINs stimmen nicht überein'); return; }
    if (a === '1234') { toast('Bitte eine andere PIN als 1234 wählen'); return; }
    try { await setPin(a); toast('PIN geändert'); onDone?.(); rerender(); } catch (e) { toast((e as Error).message); }
  };
  return html`<section class="card login"><h2>Eigene PIN festlegen</h2>
    <p>Du bist mit der Start-PIN angemeldet. Bitte lege jetzt deine eigene PIN fest.</p>
    <div class="rs"><button class="pri" @click=${go}>PIN festlegen</button>
      ${onLogout ? html`<button @click=${async () => { await logout(); onLogout(); }}>Abmelden</button>` : nothing}</div>
    ${onLogout ? html`<p class="mut small">Falsch angemeldet oder nur zum Ausprobieren? Mit „Abmelden“ kommst du zurück zur Spielerauswahl, ohne etwas zu ändern.</p>` : nothing}</section>`;
}
