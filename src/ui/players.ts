import { html } from 'lit-html';
import { S, active, createGuest, createOwnPlayer, deleteOwnPlayer, me, ownPlayers, renameOwnPlayer, setCountPrivate, type Player } from '../data/store';
import { choose, confirm, prompt, rerender, toast } from './core';

export async function addGuest(): Promise<string | null> {
  const n = await prompt('Gast hinzufügen', 'Gäste spielen nur heute mit. Ihre Statistik wird am nächsten Tag gelöscht, außer ein Admin übernimmt sie als Vereinsmitglied.', 'Name, z. B. Tom');
  if (!n) return null;
  if (active().some(p => p.name.toLowerCase() === n.toLowerCase())) { toast(`${n} gibt es heute schon`); return null; }
  const id = createGuest(n);
  toast(`${n} spielt heute als Gast mit`);
  return id;
}

// ------------------------------------------------------------------ Eigene Spieler (von außerhalb des Vereins, nur für das Mitglied sichtbar)
const taken = (n: string, except?: string) => ownPlayers().some(p => p.id !== except && p.name.toLowerCase() === n.toLowerCase());
export async function addOwn(): Promise<string | null> {
  const n = await prompt('Eigenen Spieler anlegen', 'Für Mitspieler, die nicht im Verein sind. Der Spieler bleibt gespeichert. Ihn und seine Statistik siehst nur du, wenn du angemeldet bist.', 'Name, z. B. Tom');
  if (!n) return null;
  if (taken(n)) { toast(`${n} gibt es bei dir schon`); return null; }
  const id = createOwnPlayer(n);
  toast(`${n} ist angelegt`);
  return id;
}
export async function editOwn(p: Player) {
  const v = await choose(p.name, 'Eigener Spieler, nur für dich sichtbar', [{ v: 'name', l: 'Umbenennen' }, { v: 'del', l: 'Löschen', cls: 'dang' }], true);
  if (v === 'name') {
    const n = await prompt('Umbenennen', '', 'Name', p.name);
    if (!n || n === p.name) return;
    if (taken(n, p.id)) return toast(`${n} gibt es bei dir schon`);
    renameOwnPlayer(p.id, n);
  } else if (v === 'del') {
    if (S.cur?.pids.includes(p.id)) return toast(`${p.name} spielt gerade`);
    if (!await confirm(`${p.name} löschen?`, `${p.name} und alle Werte von ${p.name} werden gelöscht. Deine eigenen Werte aus euren Spielen bleiben. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', true)) return;
    try { await deleteOwnPlayer(p.id); toast(`${p.name} gelöscht`); } catch (e) { toast((e as Error).message); }
  }
  rerender();
}
let busy = false;
/** Schalter: eigene Werte aus Spielen mit eigenen Spielern in die normale Statistik übernehmen */
export function countPrivateToggle() {
  const on = !!me()?.countPrivate;
  const flip = async () => {
    if (busy) return;
    busy = true; rerender();
    try { await setCountPrivate(!on); toast(on ? 'Zählt nicht mehr in der normalen Statistik' : 'Zählt jetzt in der normalen Statistik'); } catch (e) { toast((e as Error).message); }
    finally { busy = false; rerender(); }
  };
  return html`<button class="tog ${on ? 'on' : ''}" role="switch" aria-checked=${on} ?disabled=${busy} @click=${flip}><i></i>Meine Werte in die normale Statistik übernehmen</button>`;
}
