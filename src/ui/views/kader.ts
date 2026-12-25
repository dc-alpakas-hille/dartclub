import { html, nothing } from 'lit-html';
import {
  S, active, pname, ruleCtx, team, convertGuest, createPlayer, isAdmin, mergePlayers, resetPin, setCaptain, setMember, updatePlayer, me, ownPlayers, type Kind, type Player,
} from '../../data/store';
import { U, choose, confirm, rerender, toast } from '../core';
import { addGuest, addOwn, editOwn } from '../players';
import { mannschaftenSection } from './mannschaften';
import { checkLineup, checkTeam, clubOrder, usage, type System } from '../../domain/rules';
import { dShort, today } from '../../lib/util';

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
    ${rulesSection()}
    ${S.teams.map(t => { const ps = act.filter(p => p.teams.includes(t.id)); return html`<section class="card team"><div class="lg">${t.league}</div><h3>${t.name}</h3>
      <p class="mut small">${ps.length} Spieler · mindestens ${t.need} pro Spieltag</p>${ps.map(p => row(p, t.id))}</section>`; })}
    <section class="card team"><div class="lg">Ohne Ligabetrieb</div><h3>Vereinsmitglieder</h3>
      <p class="mut small">Spielen Training und Vereinsturniere, sehen die Ligatermine, sagen aber nicht zu. Mit PIN und dauerhafter Statistik.</p>
      ${mem.length ? mem.map(p => row(p)) : html`<p class="mut small">Noch keine.</p>`}</section>
    <section class="card team"><div class="lg">Nur heute</div><h3>Gäste</h3>
      <p class="mut small">Ohne PIN. Ihre Statistik wird in der Nacht gelöscht, außer ein Admin übernimmt sie als Vereinsmitglied.</p>
      ${gst.length ? gst.map(p => row(p)) : html`<p class="mut small">Heute keine Gäste.</p>`}
      <div class="rs"><button @click=${async () => { await addGuest(); rerender(); }}>+ Gast hinzufügen</button></div></section>
    ${me() ? html`<section class="card team"><div class="lg">Nur für dich sichtbar</div><h3>Eigene Spieler</h3>
      <p class="mut small">Mitspieler von außerhalb des Vereins. Sie bleiben gespeichert, ihre Werte stehen unter Statistik → Eigene Spieler. Andere Mitglieder und Admins sehen sie nicht.</p>
      ${ownPlayers().length ? ownPlayers().map(p => html`<div class="prow"><span>${p.name}</span><button @click=${() => editOwn(p)}>Bearbeiten</button></div>`) : html`<p class="mut small">Noch keine.</p>`}
      <div class="rs"><button @click=${async () => { await addOwn(); rerender(); }}>+ Eigener Spieler</button></div></section>` : nothing}
    ${adm ? html`<section class="card"><h3 class="h3">Spieler anlegen</h3><div class="opt">
      <div><label for="nn">Name</label><input type="text" id="nn" .value=${o.name} @input=${(e: Event) => { o.name = (e.target as HTMLInputElement).value; }} placeholder="Vor- und Nachname" autocomplete="off"></div>
      <div><label>Art</label><div class="seg sel">${(['liga', 'mitglied'] as Kind[]).map(k => html`<button class=${o.kind === k ? 'on' : ''} @click=${() => { o.kind = k; rerender(); }}>${KIND[k]}</button>`)}</div></div>
      ${o.kind === 'liga' ? html`<div><label>Mannschaften</label><div class="seg sel">${S.teams.map(t => html`<button class=${o.teams.includes(t.id) ? 'on' : ''} @click=${() => { const i = o.teams.indexOf(t.id); if (i >= 0) o.teams.splice(i, 1); else o.teams.push(t.id); rerender(); }}>${t.league}</button>`)}</div></div>` : nothing}
      <div><button class="pri" @click=${add}>Anlegen</button></div>
      <p class="mut small">Neue Spieler bekommen die Start-PIN 1234 und legen beim ersten Anmelden ihre eigene fest.</p></div></section>` : nothing}`;
}

/** Regel-Check: Einsätze und Aushilfen der Saison, Verstöße in kommenden Aufstellungen */
function rulesSection() {
  const ctx = ruleCtx(), t0 = today();
  const up = ctx.matches.filter(m => m.date >= t0).map(m => {
    const lineup = Object.keys(S.lineup).filter(k => k.startsWith(m.id + '|')).map(k => k.split('|')[1]);
    const declined = Object.keys(S.rsvps).filter(k => k.startsWith(m.id + '|') && S.rsvps[k] === 'n').map(k => k.split('|')[1]);
    return { m, xs: checkLineup(ctx, m.id, lineup, pname, declined).filter(i => i.level !== 'info') };
  }).filter(x => x.xs.length);
  const teamIssues = S.teams.flatMap(t => checkTeam(ctx, t.id));
  const sys: [System, string][] = [['mkl', 'Mühlenkreisliga'], ['odl', 'Open Darts League']];
  const tables = sys.map(([k, label]) => {
    const order = clubOrder(ctx, k), rows = usage(ctx, k).filter(r => r.helper || Object.keys(r.apps).length > 1).sort((a, b) => b.helper - a.helper);
    if (order.length < 2) return nothing;
    return html`<h4>${label}</h4>${rows.length ? html`<table class="t"><thead><tr><th>Spieler</th><th>Stamm</th>${order.map(t => html`<th class="r">${t.league.replace(/ Liga$/, '')}</th>`)}<th class="r">${k === 'mkl' ? 'Einsätze / erlaubt' : 'Aushilfen Hin / Rück'}</th></tr></thead>
      <tbody>${rows.map(r => { const tot = Object.values(r.apps).reduce((a, b) => a + b, 0); return html`<tr><td>${pname(r.playerId)}</td><td>${r.home.league.replace(/ Liga$/, '')}</td>${order.map(t => html`<td class="r">${r.apps[t.id] ?? '–'}</td>`)}
        <td class="r ${k === 'mkl' && r.limit && tot > r.limit ? 'down' : ''}">${k === 'mkl' ? `${tot} / ${r.limit ?? '–'}` : `${r.halves![0]} / ${r.halves![1]}`}</td></tr>`; })}</tbody></table>`
      : html`<p class="mut small">Bisher keine Aushilfen.</p>`}`;
  });
  const n = up.reduce((a, x) => a + x.xs.length, 0) + teamIssues.length;
  return html`<details class="card"><summary><b>Regel-Check: Aufstellungen & Aushilfen</b> <span class="small ${n ? 'down' : 'mut'}">· ${n ? n + ' Hinweis' + (n > 1 ? 'e' : '') : 'alles in Ordnung'}</span></summary>
    <p class="mut small">Prüft Aufstellungen nach den Regelwerken der Mühlenkreisliga (Stand Juli 2026) und der ODL (Stand Februar 2026): Aushelfen nur eine Stufe nach unten, höchstens eine Aushilfe je Spieltag, keine Aushilfe an den letzten drei MKL-Spieltagen, Einsatzgrenze bei mehreren Mannschaften, ODL einmal pro Halbserie, 3 bis 9 Spieler. Gezählt werden in 3K gespielte Einzel und die Aufstellungen kommender Spiele.</p>
    ${teamIssues.length ? html`<ul class="rules">${teamIssues.map(i => html`<li class=${i.level}><b>!</b> ${i.text} <span class="mut">(${i.rule})</span></li>`)}</ul>` : nothing}
    ${up.length ? html`<h4>Kommende Spiele</h4>${up.map(({ m, xs }) => html`<div class="small"><b>${dShort(m.date)} · ${team(m.teamId)?.league}</b></div>
      <ul class="rules">${xs.map(i => html`<li class=${i.level}><b>${i.level === 'error' ? '✗' : '!'}</b> ${i.text} <span class="mut">(${i.rule})</span></li>`)}</ul>`)}` : html`<p class="small">Keine Verstöße in den Aufstellungen kommender Spiele.</p>`}
    ${tables}</details>`;
}
