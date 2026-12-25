import { html, nothing } from 'lit-html';
import { logout, registerDevice } from '../../data/auth';
import { S, autodarts, flush, isAdmin, isDevice, me, rememberAutodarts, retryFailed, setPin, setPrivacy, viewerCode, viewerToken, type AdStatus } from '../../data/store';
import { choose, confirm, pinPad, prompt, rerender, toast } from '../core';
import { inputMode, setInputMode } from './training';
import { setTheme, theme, type Theme } from '../theme';

export function kontoView(onSessionChange: () => void) {
  const m = me(), mode = inputMode();
  const changePin = async () => {
    const a = await pinPad('Neue PIN');
    if (!a) return;
    const b = await pinPad('Neue PIN wiederholen');
    if (a !== b) return toast('Die beiden PINs stimmen nicht überein');
    try { await setPin(a); toast('PIN geändert'); } catch (e) { toast((e as Error).message); }
  };
  const device = async () => {
    const n = await prompt('Vereinsgerät einrichten', 'Dieses Gerät bleibt dauerhaft angemeldet, ohne Spielerkonto. Spieler bestätigen sich am Gerät mit ihrer PIN. Du wirst dabei abgemeldet.', 'Name, z. B. Tablet Board 1');
    if (n === null) return;
    try { await registerDevice(n || 'Vereinsgerät'); toast('Gerät eingerichtet'); onSessionChange(); } catch (e) { toast((e as Error).message); }
  };
  const out = async () => {
    if (S.pending && !(await confirm('Abmelden?', `${S.pending} Änderungen sind noch nicht hochgeladen und gehen beim Abmelden verloren.`, 'Trotzdem abmelden', true))) return;
    await logout(); onSessionChange();
  };
  return html`<div class="head"><h2>${m ? m.name : S.who?.device ?? 'Konto'}</h2>
      <span class="mut small">${isDevice() ? 'Vereinsgerät' : isAdmin() ? 'Admin' : m?.kind === 'liga' ? 'Ligaspieler' : 'Vereinsmitglied'}</span></div>
    <section class="card opt">
      <div><label>Darstellung auf diesem Gerät</label><div class="seg sel">${([['auto', 'Automatisch'], ['light', 'Hell'], ['dark', 'Dunkel']] as [Theme, string][]).map(([v, l]) =>
        html`<button class=${theme() === v ? 'on' : ''} @click=${() => { setTheme(v); rerender(); }}>${l}</button>`)}</div>
        <p class="mut small">Automatisch folgt der Einstellung des Geräts. Vereinsgeräte (Tablets) sind ab Werk dunkel.</p></div>
      <div><label>Eingabe beim Zählen</label><div class="seg sel">
        <button class=${mode === 'visit' ? 'on' : ''} @click=${() => { setInputMode('visit'); rerender(); }}>Aufnahme gesamt (60)</button>
        <button class=${mode === 'darts' ? 'on' : ''} @click=${() => { setInputMode('darts'); rerender(); }}>Jeder Dart einzeln (T20)</button></div>
        <p class="mut small">Gilt für dieses Gerät. Im Spiel lässt sich jederzeit umschalten.</p></div>
      ${m ? html`<div><button @click=${changePin}>PIN ändern</button></div>` : nothing}
      ${m ? privacyPanel() : nothing}
      ${m ? autodartsPanel() : nothing}
      ${isAdmin() ? html`<div><button @click=${device}>Dieses Gerät als Vereinsgerät einrichten</button></div>` : nothing}
      ${isAdmin() ? viewerPanel() : nothing}
      <div class="small mut">${S.online ? 'Online' : 'Offline'} · ${S.pending ? `${S.pending} Änderungen warten auf Upload` : 'alles hochgeladen'}
        ${S.pending && S.online ? html` <button class="lnk" @click=${() => flush()}>Jetzt hochladen</button>` : nothing}</div>
      ${S.failed ? html`<div class="small"><b>${S.failed} ${S.failed === 1 ? 'Änderung wurde' : 'Änderungen wurden'} vom Server abgelehnt</b> und ${S.failed === 1 ? 'ist' : 'sind'} auf diesem Gerät gesichert.
        <button class="lnk" @click=${() => { retryFailed(); toast('Wird nochmal gesendet'); }}>Nochmal senden</button></div>` : nothing}
      <div><button class="dang" @click=${out}>Abmelden</button></div></section>
    <p class="mut small">Dart-Vereins-App · Version ${__APP_VERSION__}</p>`;
}

/** Wer sieht meine Spiele? Trainings- und Autodarts-Spiele lassen sich für andere ausblenden */
let privBusy = false;
function privacyPanel() {
  const m = me()!, tr = !m.hideTraining, ad = !m.hideAd;
  const save = async (showTr: boolean, showAd: boolean) => {
    if (privBusy) return;
    privBusy = true; rerender();
    try { await setPrivacy(!showTr, !showAd); toast('Gespeichert'); } catch (e) { toast((e as Error).message); }
    finally { privBusy = false; rerender(); }
  };
  const tog = (on: boolean, l: string, f: () => void) => html`<button class="tog ${on ? 'on' : ''}" role="switch" aria-checked=${on} ?disabled=${privBusy} @click=${f}><i></i>${l}</button>`;
  return html`<div><label>Für andere Mitglieder sichtbar</label>
    <div class="ctl">${tog(tr, 'Meine Trainingsspiele', () => save(!tr, ad))}${tog(ad, 'Meine Autodarts-Spiele', () => save(tr, !ad))}</div>
    <p class="mut small">Ausgeschaltet siehst nur du sie, auch Admins und Vereinsgeräte nicht. Gemeinsame Trainingsspiele sehen deine Mitspieler weiterhin. In Vereinsrangliste und Bestenliste zählen ausgeblendete Spiele nicht. Liga- und Turnierspiele sind immer für alle Mitglieder sichtbar.</p></div>`;
}

/** Admin: Zuschauer-Link für Fernseher/Bildschirme ohne Anmeldung */
const V = { token: '', code: '', busy: false };
function viewerPanel() {
  if (!V.token && !V.busy) { V.busy = true; Promise.all([viewerToken(), viewerCode()]).then(([t, c]) => { V.token = t; V.code = c; }).catch(e => toast((e as Error).message)).finally(() => { V.busy = false; rerender(); }); }
  const url = V.token ? `${location.origin}${location.pathname}#tv=${V.token}` : '';
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link kopiert'); } catch { toast(url); } };
  const renew = async () => {
    if (!await confirm('Neuen Zuschauer-Link und Code erzeugen?', 'Alle Bildschirme mit dem alten Link oder Code zeigen danach nichts mehr an und müssen den neuen Link öffnen.', 'Neu erzeugen', true)) return;
    try { V.token = await viewerToken(true); V.code = await viewerCode(); toast('Neuer Link und Code erzeugt'); rerender(); } catch (e) { toast((e as Error).message); }
  };
  return html`<div><label>Zuschauer-Link (Live ohne Anmeldung)</label>
    <p class="mut small">Für Fernseher oder Bildschirme im Vereinsheim: Der Link zeigt nur die gerade laufenden Spiele, ohne Anmeldung und ohne Bedienung. Nur an Vereinsgeräte weitergeben, nicht öffentlich posten.</p>
    ${V.code ? html`<p>Zuschauer-Code: <b class="vcode">${V.code}</b></p><p class="mut small">Am Fernseher die App-Adresse öffnen, „Nur zuschauen“ wählen und den Code eintippen. Alternativ den Link öffnen.</p>` : nothing}
    ${url ? html`<div class="rs"><a class="btn" href=${url} target="_blank" rel="noopener">Öffnen</a><button @click=${copy}>Link kopieren</button><button class="lnk" @click=${renew}>Neu erzeugen</button></div>` : html`<p class="mut small">Lade …</p>`}</div>`;
}

/** Eigenes Autodarts-Konto verbinden: Anmeldung per Code aus der Mail (oder Passwort), danach Spiele übernehmen */
const A = { st: null as AdStatus | null, loading: false, busy: false, step: 'email' as 'email' | 'code' | 'pw', email: '', code: '', pw: '', err: '' };
const when = (iso?: string | null) => iso ? new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' Uhr' : 'noch nie';
const resultText = (r?: AdStatus['last_result']) => !r ? '' : `${r.added} ${r.added === 1 ? 'neues Spiel' : 'neue Spiele'} übernommen${r.partial ? ', weitere folgen beim nächsten Abgleich' : ''}${r.errors?.length ? ` (${r.errors.length} Fehler)` : ''}`;

async function adRun(body: Record<string, unknown>, ok?: (r: AdStatus & { sent?: boolean }) => void) {
  A.busy = true; A.err = ''; rerender();
  try { const r = await autodarts(body); ok?.(r); }
  catch (e) { A.err = (e as Error).message; }
  finally { A.busy = false; rerender(); }
}
const connected = (r: AdStatus) => {
  A.st = r; A.step = 'email'; A.code = ''; A.pw = '';
  rememberAutodarts(!!r.connected);
  if (r.result) toast(resultText(r.result));
};

function autodartsPanel() {
  if (!A.st && !A.loading && S.online) { A.loading = true; autodarts({ action: 'status' }).then(r => { A.st = r; rememberAutodarts(!!r.connected); }).catch(e => { A.err = (e as Error).message; }).finally(() => { A.loading = false; rerender(); }); }
  const mine = (S.ad ?? []).filter(g => g.playerId === S.who?.player).length;
  const val = (k: 'email' | 'code' | 'pw') => (e: Event) => { A[k] = (e.target as HTMLInputElement).value; };
  const head = html`<label>Autodarts</label>`;
  if (!A.st) return html`<div>${head}<p class="mut small">${S.online ? 'Lade …' : 'Nur mit Internet verfügbar.'}</p></div>`;
  const err = A.err ? html`<p class="small" style="color:var(--r)">${A.err}</p>` : nothing;
  if (A.st.connected) {
    const sync = () => adRun({ action: 'sync' }, r => { A.st = { ...A.st!, ...r }; toast(r.skipped ? 'Gerade erst abgeglichen' : resultText(r.result) || 'Abgeglichen'); });
    const off = async () => {
      const c = await choose('Autodarts trennen?', 'Die App holt danach keine neuen Spiele mehr aus Autodarts.', [
        { v: 'keep', l: 'Trennen, Spiele behalten' }, { v: 'purge', l: 'Trennen und übernommene Spiele löschen', cls: 'dang' }]);
      if (!c) return;
      await adRun({ action: 'disconnect', purge: c === 'purge' }, r => { A.st = r; rememberAutodarts(false); toast('Autodarts getrennt'); });
    };
    return html`<div>${head}
      <p>Verbunden${A.st.name ? html` als <b>${A.st.name}</b>` : nothing} · ${mine} ${mine === 1 ? 'Spiel' : 'Spiele'} in der Statistik</p>
      <p class="mut small">Zuletzt abgeglichen: ${when(A.st.last_sync)}${A.st.last_result ? ` · ${resultText(A.st.last_result)}` : ''}. Neue 501-Spiele gegen echte Gegner kommen beim Öffnen der App automatisch dazu (höchstens alle 3 Stunden) und erscheinen in der Statistik als „Autodarts“.</p>
      ${err}<div class="rs"><button ?disabled=${A.busy} @click=${sync}>${A.busy ? 'Gleiche ab …' : 'Jetzt abgleichen'}</button><button class="lnk dang" ?disabled=${A.busy} @click=${off}>Trennen</button></div></div>`;
  }
  const intro = html`<p class="mut small">Verbinde dein Autodarts-Konto, dann kommen deine 501-Spiele gegen echte Gegner (ohne Bots und Solo) mit Ø, First 9, Checkouts und 180ern in deine Statistik. Dein Passwort wird nicht gespeichert, nur eine Anmeldung, die du hier jederzeit trennen kannst.${A.st.name ? ' Die letzte Verbindung ist abgelaufen, bitte neu verbinden.' : ''}</p>`;
  const email = html`<input type="text" inputmode="email" autocomplete="email" placeholder="E-Mail deines Autodarts-Kontos" .value=${A.email} @input=${val('email')}>`;
  if (A.step === 'code') return html`<div>${head}
      <p class="small">Autodarts hat einen Code an <b>${A.email}</b> geschickt. Bitte hier eingeben:</p>
      <input type="text" inputmode="numeric" autocomplete="one-time-code" placeholder="Code aus der Mail" .value=${A.code} @input=${val('code')}
        @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') (e.target as HTMLElement).parentElement?.querySelector<HTMLButtonElement>('button.pri')?.click(); }}>
      ${err}<div class="rs" style="margin-top:8px"><button class="pri" ?disabled=${A.busy} @click=${() => adRun({ action: 'verify', email: A.email, code: A.code }, connected)}>${A.busy ? 'Verbinde und hole Spiele …' : 'Verbinden'}</button>
        <button class="lnk" ?disabled=${A.busy} @click=${() => { A.step = 'email'; A.err = ''; rerender(); }}>Zurück</button></div></div>`;
  if (A.step === 'pw') return html`<div>${head}${intro}${email}
      <input type="password" autocomplete="current-password" placeholder="Autodarts-Passwort" style="margin-top:8px" .value=${A.pw} @input=${val('pw')}>
      ${err}<div class="rs" style="margin-top:8px"><button class="pri" ?disabled=${A.busy} @click=${() => adRun({ action: 'login', email: A.email, password: A.pw }, connected)}>${A.busy ? 'Verbinde und hole Spiele …' : 'Verbinden'}</button>
        <button class="lnk" ?disabled=${A.busy} @click=${() => { A.step = 'email'; A.pw = ''; A.err = ''; rerender(); }}>Lieber mit Code aus der Mail</button></div></div>`;
  return html`<div>${head}${intro}${email}
    ${err}<div class="rs" style="margin-top:8px"><button class="pri" ?disabled=${A.busy} @click=${() => adRun({ action: 'code', email: A.email }, () => { A.step = 'code'; })}>${A.busy ? 'Sende …' : 'Code per Mail anfordern'}</button>
      <button class="lnk" ?disabled=${A.busy} @click=${() => { A.step = 'pw'; A.err = ''; rerender(); }}>Mit Passwort anmelden</button></div>
    <p class="mut small">Meldest du dich bei Autodarts mit Google oder Apple an, nimm den Code per Mail.</p></div>`;
}
