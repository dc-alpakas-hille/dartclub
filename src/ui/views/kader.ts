import { html, nothing } from 'lit-html';
import {
  S, active, convertGuest, createPlayer, isAdmin, mergePlayers, resetPin, setCaptain, setMember, updatePlayer, type Kind, type Player,
} from '../../data/store';
import { U, choose, confirm, rerender, toast } from '../core';
import { addGuest } from '../players';
import { mannschaftenSection } from './mannschaften';

const KIND: Record<Kind, string> = { liga: 'Ligaspieler', mitglied: 'Vereinsmitglied ohne Liga', gast: 'Gast (nur heute)' };

async function playerMenu(p: Player) {
  const opts: { v: string; l: string; cls?: string }[] = [];
  if (p.kind === 'gast') opts.push({ v: 'conv', l: 'Als Vereinsmitglied übernehmen', cls: 'pri' });
  else {
    for (const t of S.teams) opts.push({ v: 't:' + t.id, l: (p.teams.includes(t.id) ? 'Aus ' : 'Zu ') + t.league + (p.teams.includes(t.id) ? ' entfernen' : ' hinzufügen') });
    for (const t of S.teams.filter(t => p.teams.includes(t.id)))
      opts.push({ v: 'c:' + t.id, l: p.captainOf?.includes(t.id) ? `Kapitän ${t.league}: entziehen` : `Zum Kapitän ${t.league} machen` });
    opts.push({ v: 'pin', l: 'PIN auf 1234 zurücksetzen' }, { v: 'adm', l: p.isAdmin ? 'Admin-Rechte entziehen' : 'Zum Admin machen' }, { v: 'merge', l: 'Doppelt? Mit anderem Eintrag zusammenführen' });
  }
  opts.push({ v: 'del', l: 'Entfernen', cls: 'dang' });
  const v = await choose(p.name, p.kind === 'gast' ? 'Gast von heute' : p.teams.length ? 'Ligaspieler' : 'Vereinsmitglied ohne Liga', opts, true);
  if (!v) return;
  try {
    if (v === 'conv') { await convertGuest(p.id); toast(`${p.name} ist jetzt Vereinsmitglied, PIN 1234`); }
    else if (v.startsWith('c:')) { const t = v.slice(2), on = !p.captainOf?.includes(t); await setCaptain(p.id, t, on); toast(on ? `${p.name} ist jetzt Kapitän` : 'Kapitänsrolle entzogen'); }
    else if (v.startsWith('t:')) { const t = v.slice(2); setMember(p.id, t, !p.teams.includes(t)); }
    else if (v === 'pin') { await resetPin(p.id); toast('PIN zurückgesetzt auf 1234'); }
    else if (v === 'merge') await mergeDlg(p);
    else if (v === 'adm') updatePlayer(p.id, { is_admin: !p.isAdmin });
    else if (v === 'del' && await confirm(`${p.name} entfernen?`, 'Die bisherige Statistik bleibt erhalten, der Spieler taucht aber in keiner Auswahl mehr auf.', 'Entfernen', true)) updatePlayer(p.id, { archived: true });
  } catch (e) { toast((e as Error).message); }
  rerender();
}

/** Doppelte Einträge (z. B. aus 3K mit anderer Schreibweise) zu einem Spieler zusammenführen */
async function mergeDlg(p: Player) {
  const others = S.players.filter(x => x.id !== p.id && !x.archived && x.kind !== 'gast')
    .sort((a, b) => Number(b.name.split(' ')[0] === p.name.split(' ')[0]) - Number(a.name.split(' ')[0] === p.name.split(' ')[0]) || a.name.localeCompare(b.name));
  const into = await choose(`${p.name} zusammenführen mit …`, 'Wähle den anderen Eintrag derselben Person.', others.map(x => ({ v: x.id, l: x.name })), true);
  if (!into) return;
  const q = S.players.find(x => x.id === into)!;
  const keep = await choose('Welcher Name bleibt?', 'Alles vom anderen Eintrag (Mannschaften, Zusagen, Spiele, Ligawerte, Turniere) wird übernommen. Der andere Name wird gemerkt, damit der 3K-Abgleich ihn künftig richtig zuordnet.',
    [{ v: q.id, l: q.name }, { v: p.id, l: p.name }], true);
  if (!keep) return;
  const from = keep === p.id ? q : p, to = keep === p.id ? p : q;
  if (!await confirm(`„${from.name}“ in „${to.name}“ übernehmen?`, 'Das lässt sich nicht rückgängig machen.', 'Zusammenführen', true)) return;
  await mergePlayers(from.id, to.id);
  toast(`${from.name} ist jetzt Teil von ${to.name}`);
}

export function kaderView() {
  const adm = isAdmin(), act = active();
  const o = (U.np ??= { name: '', kind: 'liga' as Kind, teams: [] as string[] });
  const row = (p: Player, team?: string) => html`<div class="prow"><span>${p.name}${team && p.captainOf?.includes(team) ? html` <span class="chip y">Kapitän</span>` : nothing}${p.isAdmin ? html` <span class="chip">Admin</span>` : nothing}${p.kind === 'gast' ? html` <span class="chip m">Gast</span>` : nothing}</span>
    ${adm ? html`<button @click=${() => playerMenu(p)}>Bearbeiten</button>` : nothing}</div>`;
  const add = async () => {
    const n = o.name.trim();
    if (!n) return toast('Bitte einen Namen eingeben');
    if (act.some(p => p.name.toLowerCase() === n.toLowerCase())) return toast('Den Namen gibt es schon');
    if (o.kind === 'liga' && !o.teams.length) return toast('Bitte mindestens eine Mannschaft wählen');
    try { await createPlayer(n, o.kind, o.kind === 'liga' ? o.teams : []); toast(`${n} angelegt, Start-PIN 1234`); U.np = null; rerender(); }
    catch (e) { toast((e as Error).message); }
  };
  const mem = act.filter(p => p.kind === 'mitglied'), gst = act.filter(p => p.kind === 'gast');
  return html`<div class="head"><h2>Kader</h2></div>
    ${adm ? nothing : html`<p class="mut small">Bearbeiten können nur Admins.</p>`}
    ${mannschaftenSection()}
    ${S.teams.map(t => { const ps = act.filter(p => p.teams.includes(t.id)); return html`<section class="card team"><div class="lg">${t.league}</div><h3>${t.name}</h3>
      <p class="mut small">${ps.length} Spieler · mindestens ${t.need} pro Spieltag</p>${ps.map(p => row(p, t.id))}</section>`; })}
    <section class="card team"><div class="lg">Ohne Ligabetrieb</div><h3>Vereinsmitglieder</h3>
      <p class="mut small">Spielen Training und Vereinsturniere, sehen die Ligatermine, sagen aber nicht zu. Mit PIN und dauerhafter Statistik.</p>
      ${mem.length ? mem.map(p => row(p)) : html`<p class="mut small">Noch keine.</p>`}</section>
    <section class="card team"><div class="lg">Nur heute</div><h3>Gäste</h3>
      <p class="mut small">Ohne PIN. Ihre Statistik wird in der Nacht gelöscht, außer ein Admin übernimmt sie als Vereinsmitglied.</p>
      ${gst.length ? gst.map(p => row(p)) : html`<p class="mut small">Heute keine Gäste.</p>`}
      <div class="rs"><button @click=${async () => { await addGuest(); rerender(); }}>+ Gast hinzufügen</button></div></section>
    ${adm ? html`<section class="card"><h3 class="h3">Spieler anlegen</h3><div class="opt">
      <div><label for="nn">Name</label><input type="text" id="nn" .value=${o.name} @input=${(e: Event) => { o.name = (e.target as HTMLInputElement).value; }} placeholder="Vor- und Nachname" autocomplete="off"></div>
      <div><label>Art</label><div class="seg sel">${(['liga', 'mitglied'] as Kind[]).map(k => html`<button class=${o.kind === k ? 'on' : ''} @click=${() => { o.kind = k; rerender(); }}>${KIND[k]}</button>`)}</div></div>
      ${o.kind === 'liga' ? html`<div><label>Mannschaften</label><div class="seg sel">${S.teams.map(t => html`<button class=${o.teams.includes(t.id) ? 'on' : ''} @click=${() => { const i = o.teams.indexOf(t.id); if (i >= 0) o.teams.splice(i, 1); else o.teams.push(t.id); rerender(); }}>${t.league}</button>`)}</div></div>` : nothing}
      <div><button class="pri" @click=${add}>Anlegen</button></div>
      <p class="mut small">Neue Spieler bekommen die Start-PIN 1234 und legen beim ersten Anmelden ihre eigene fest.</p></div></section>` : nothing}`;
}
