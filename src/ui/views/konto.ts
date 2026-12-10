import { html, nothing } from 'lit-html';
import { logout, registerDevice } from '../../data/auth';
import { S, flush, isAdmin, isDevice, me, setPin } from '../../data/store';
import { confirm, pinPad, prompt, rerender, toast } from '../core';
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
      ${isAdmin() ? html`<div><button @click=${device}>Dieses Gerät als Vereinsgerät einrichten</button></div>` : nothing}
      <div class="small mut">${S.online ? 'Online' : 'Offline'} · ${S.pending ? `${S.pending} Änderungen warten auf Upload` : 'alles hochgeladen'}
        ${S.pending && S.online ? html` <button class="lnk" @click=${() => flush()}>Jetzt hochladen</button>` : nothing}</div>
      <div><button class="dang" @click=${out}>Abmelden</button></div></section>
    <p class="mut small">Dart-Vereins-App · Version ${__APP_VERSION__}</p>`;
}
