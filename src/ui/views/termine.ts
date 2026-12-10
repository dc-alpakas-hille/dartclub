import { html, nothing } from 'lit-html';
import { checkLineup, systemOf, type Issue, type RuleCtx } from '../../domain/rules';
import {
  S, calendarToken, canManage, ruleCtx, deleteEvent, deleteMatch, saveEvent, setEventRsvp, setEventRsvpWithPin, type ClubEvent, isAdmin, isDevice, me, player, pname, saveMatch, setLineup, setRsvp, setRsvpWithPin, team, tourRegister, type Match, type Rsvp,
} from '../../data/store';
import { MONTHS, WD, dShort, hm, parseYmd, today, uuid, ymd } from '../../lib/util';
import { derive, type Tournament } from '../../domain/tournament';
import { U, choose, confirm, pinPad, prompt, rerender, toast } from '../core';
import { functionUrl } from '../../data/supabase';
import { downloadIcs } from '../../lib/ics';

const LABEL: Record<Rsvp, string> = { y: 'Ich bin dabei', m: 'Vielleicht', n: 'Kann nicht' };

async function rsvpOnDevice(m: Match) {
  const roster = S.players.filter(p => !p.archived && p.teams.includes(m.teamId));
  const pid = await choose('Wer antwortet?', '', roster.map(p => ({ v: p.id, l: p.name })), true);
  if (!pid) return;
  const st = await choose(`${player(pid)!.name}: Zusage`, '', [
    { v: 'y', l: LABEL.y, cls: 'pri' }, { v: 'm', l: LABEL.m }, { v: 'n', l: LABEL.n }, { v: 'x', l: 'Antwort löschen' }]);
  if (!st) return;
  const pin = await pinPad(`PIN für ${player(pid)!.name}`);
  if (!pin) return;
  try {
    const r = await setRsvpWithPin(m.id, pid, st === 'x' ? null : (st as Rsvp), pin);
    toast(r === 'ok' ? 'Gespeichert' : 'PIN falsch');
  } catch (e) { toast((e as Error).message); }
}

/** Regel-Check-Hinweise unter der Aufstellung (nur für Kapitäne und Admins) */
function issuesBlock(xs: Issue[]) {
  if (!xs.length) return nothing;
  const ic = { error: '✗', warn: '!', info: 'i' };
  return html`<ul class="rules">${xs.map(i => html`<li class=${i.level}><b>${ic[i.level]}</b> ${i.text} <span class="mut">(${i.rule})</span></li>`)}</ul>`;
}

/** Kapitän/Admin: Spieler einer anderen Mannschaft des Vereins als Aushilfe aufstellen */
async function addHelper(m: Match, ctx: RuleCtx, lineup: string[]) {
  const t = team(m.teamId), sys = t ? systemOf(t.league) : null;
  const pool = S.players.filter(p => !p.archived && !p.teams.includes(m.teamId) && !lineup.includes(p.id)
    && p.teams.some(tid => { const o = team(tid); return o && (!sys || systemOf(o.league) === sys); }));
  if (!pool.length) return toast('Keine Spieler aus anderen Mannschaften dieser Liga');
  const declined = Object.keys(S.rsvps).filter(k => k.startsWith(m.id + '|') && S.rsvps[k] === 'n').map(k => k.split('|')[1]);
  const opts = pool.map(p => {
    const bad = checkLineup(ctx, m.id, [...lineup, p.id], pname, declined).filter(i => i.level === 'error' && i.playerId === p.id);
    const from = p.teams.map(tid => team(tid)?.league).filter(Boolean).join(', ');
    return { v: p.id, l: `${p.name} · ${from}${bad.length ? ' · ✗ nicht erlaubt' : ''}`, cls: bad.length ? 'dang' : '' };
  }).sort((a, b) => Number(a.cls === 'dang') - Number(b.cls === 'dang') || a.l.localeCompare(b.l));
  const v = await choose('Aushilfe aufstellen', `Spieler aus anderen Mannschaften für ${t?.league ?? ''}. Die App prüft das Regelwerk und zeigt Verstöße unter der Aufstellung.`, opts, true);
  if (!v) return;
  setLineup(m.id, v, true);
  const errs = checkLineup(ruleCtx(), m.id, [...lineup, v], pname, declined).filter(i => i.level === 'error');
  if (errs.length) toast('Achtung: ' + errs[0].text);
  rerender();
}

const STATUS: Record<Rsvp, string> = { y: 'Zugesagt', m: 'Vielleicht', n: 'Abgesagt' };

/** Kapitän/Admin: Antwort und Aufstellung für einen Spieler setzen */
async function managePlayer(m: Match, pid: string) {
  const k = m.id + '|' + pid, cur = S.rsvps[k], up = !!S.lineup[k];
  const v = await choose(player(pid)!.name, cur ? 'Antwort: ' + STATUS[cur] : 'Noch keine Antwort', [
    { v: 'L', l: up ? 'Nicht mehr aufstellen' : 'Aufstellen', cls: up ? '' : 'pri' },
    ...(['y', 'm', 'n'] as Rsvp[]).filter(s => s !== cur).map(s => ({ v: s, l: 'Als „' + STATUS[s] + '“ eintragen' })),
    ...(cur ? [{ v: 'x', l: 'Antwort löschen' }] : []),
  ], true);
  if (!v) return;
  if (v === 'L') {
    setLineup(m.id, pid, !up);
    if (!up) {
      const lineup = Object.keys(S.lineup).filter(x => x.startsWith(m.id + '|')).map(x => x.split('|')[1]);
      const errs = checkLineup(ruleCtx(), m.id, lineup, pname).filter(i => i.level === 'error' && i.playerId === pid);
      if (errs.length) toast('Achtung: ' + errs[0].text);
    }
  }
  else setRsvp(m.id, pid, v === 'x' ? null : (v as Rsvp));
  rerender();
}

const matchTitle = (m: Match) => `${team(m.teamId)?.league ?? ''}: ${m.home ? 'Heim gegen' : 'Auswärts bei'} ${m.opponent}${m.competition !== 'Liga' ? ` (${m.competition})` : ''}`;

function toCalendar(m: Match) {
  const d = new Date(m.startsAt);
  downloadIcs({ uid: m.id, start: d, hours: 4, title: matchTitle(m), location: [m.venue, m.address].filter(Boolean).join(', ') || undefined,
    description: `${team(m.teamId)?.name ?? ''}\nZu- und Absagen in der Vereins-App.` }, `Spiel ${ymd(d)} ${m.opponent}.ics`.replace(/[^\p{L}\p{N} .-]/gu, ''));
}

/** Kalender-Abo: Adresse mit Vereins-Token und gewählten Mannschaften */
function calendarPanel() {
  const c = (U.cal ??= { teams: me()?.teams.length ? [...me()!.teams] : S.teams.map(t => t.id), token: null as string | null, busy: false });
  if (!c.token && !c.busy) { c.busy = true; calendarToken().then(t => { c.token = t; }).catch(e => toast((e as Error).message)).finally(() => { c.busy = false; rerender(); }); }
  const url = c.token ? `${functionUrl('calendar')}?t=${c.token}${c.teams.length && c.teams.length < S.teams.length ? '&teams=' + c.teams.join(',') : ''}` : '';
  const webcal = url.replace(/^https?:/, 'webcal:');
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Adresse kopiert'); } catch { prompt('Adresse kopieren', 'Bitte markieren und kopieren:', '', url); } };
  const renew = async () => {
    if (!await confirm('Neue Kalenderadresse erzeugen?', 'Alle bisherigen Kalender-Abos im Verein hören dann auf, sich zu aktualisieren, und müssen neu eingerichtet werden. Nur nötig, wenn die Adresse in falsche Hände geraten ist.', 'Neu erzeugen', true)) return;
    try { c.token = await calendarToken(true); toast('Neue Adresse erzeugt'); rerender(); } catch (e) { toast((e as Error).message); }
  };
  return html`<section class="card opt cal"><h3>Spiele im eigenen Kalender</h3>
    <p class="small">Als Abo landen alle Spiele im Kalender und aktualisieren sich von selbst, wenn sich bei 3K etwas ändert. Einzelne Spiele gehen auch über „In Kalender eintragen“ beim Termin.</p>
    <div><label>Mannschaften</label><div class="seg sel">${S.teams.map(t => html`<button class=${c.teams.includes(t.id) ? 'on' : ''} @click=${() => {
      const i = c.teams.indexOf(t.id); if (i >= 0) { if (c.teams.length > 1) c.teams.splice(i, 1); } else c.teams.push(t.id); rerender(); }}>${t.league}</button>`)}</div></div>
    ${url ? html`<div class="rs"><a class="btn pri" href=${webcal}>Kalender abonnieren</a><button @click=${copy}>Adresse kopieren</button></div>
      <details class="small"><summary>So geht's je nach Kalender</summary><ul>
        <li><b>iPhone/iPad, Mac:</b> „Kalender abonnieren“ antippen und bestätigen.</li>
        <li><b>Outlook (PC):</b> Adresse kopieren → Kalender → Kalender hinzufügen → Aus dem Internet abonnieren → einfügen.</li>
        <li><b>Google Kalender (auch Android):</b> Adresse kopieren, am PC calendar.google.com öffnen → links „Weitere Kalender +“ → „Per URL“ → einfügen. Erscheint danach auch in der Handy-App.</li>
      </ul><p class="mut">Die Adresse ist nur für Vereinsmitglieder gedacht, bitte nicht öffentlich teilen. Google aktualisiert Abos nur alle paar Stunden.</p></details>`
      : html`<p class="mut small">Lade Kalenderadresse …</p>`}
    <div class="rs"><button @click=${() => { U.showCal = false; rerender(); }}>Schließen</button>${isAdmin() && url ? html`<button class="lnk dang" @click=${renew}>Adresse neu erzeugen</button>` : nothing}</div></section>`;
}

function matchForm() {
  const f = (U.mform ??= { team: S.teams[0]?.id, date: ymd(new Date()), time: '19:30', home: true, opp: '', venue: '', addr: '', comp: 'Liga' });
  const save = (e: Event) => {
    e.preventDefault();
    if (!f.opp.trim()) return toast('Bitte den Gegner eintragen');
    const [y, mo, d] = f.date.split('-').map(Number), [h, mi] = f.time.split(':').map(Number);
    saveMatch({ id: uuid(), teamId: f.team, startsAt: new Date(y, mo - 1, d, h, mi).toISOString(), home: f.home, opponent: f.opp.trim(), venue: f.venue.trim() || null, address: f.addr.trim() || null, competition: f.comp });
    U.mform = null; U.showForm = false; toast('Termin angelegt'); rerender();
  };
  const inp = (k: string) => (e: Event) => { f[k] = (e.target as HTMLInputElement).value; };
  return html`<form class="card opt" @submit=${save}><h3>Termin anlegen</h3>
    <div><label>Mannschaft</label><div class="seg sel">${S.teams.map(t => html`<button type="button" class=${f.team === t.id ? 'on' : ''} @click=${() => { f.team = t.id; rerender(); }}>${t.league}</button>`)}</div></div>
    <div class="row2"><div><label for="md">Datum</label><input type="date" id="md" .value=${f.date} @input=${inp('date')}></div>
      <div><label for="mt">Uhrzeit</label><input type="time" id="mt" .value=${f.time} @input=${inp('time')}></div></div>
    <div><label>Wo</label><div class="seg sel"><button type="button" class=${f.home ? 'on' : ''} @click=${() => { f.home = true; rerender(); }}>Heim</button><button type="button" class=${!f.home ? 'on' : ''} @click=${() => { f.home = false; rerender(); }}>Auswärts</button></div></div>
    <div><label>Wettbewerb</label><div class="seg sel">${['Liga', 'Pokal'].map(c => html`<button type="button" class=${f.comp === c ? 'on' : ''} @click=${() => { f.comp = c; rerender(); }}>${c}</button>`)}</div></div>
    <div><label for="mo">Gegner</label><input type="text" id="mo" .value=${f.opp} @input=${inp('opp')} autocomplete="off"></div>
    <div><label for="mv">Spiellokal</label><input type="text" id="mv" .value=${f.venue} @input=${inp('venue')} placeholder=${f.home ? 'leer = Heimspielstätte' : ''}></div>
    <div><label for="ma">Adresse</label><input type="text" id="ma" .value=${f.addr} @input=${inp('addr')}></div>
    <div class="rs"><button class="pri">Speichern</button><button type="button" @click=${() => { U.showForm = false; rerender(); }}>Abbrechen</button></div></form>`;
}

export function termineView() {
  const m = me(), hasT = !!m?.teams.length, now = new Date(Date.now() - 6 * 3600e3).toISOString();
  let f: string = U.tf ?? 'mine';
  if (f === 'mine' && !hasT) f = 'all';
  let ms = S.matches.filter(x => x.startsAt >= now);
  if (f === 'mine') ms = ms.filter(x => m!.teams.includes(x.teamId)); else if (f !== 'all') ms = ms.filter(x => x.teamId === f);
  const filters: [string, string][] = [...(hasT ? [['mine', 'Meine Mannschaften'] as [string, string]] : []), ['all', 'Alle'], ...S.teams.map(t => [t.id, t.league] as [string, string])];
  // nur das nächste Mittwochs-Trainingsturnier, das noch nicht zu Ende gespielt ist; nicht in den Filtern einzelner Mannschaften
  const nextTour = f === 'mine' || f === 'all' ? S.tournaments.filter(t => t.kind === 'weekly' && t.date >= today() && (t.status === 'open' || !derive(t, new Map(Object.entries(S.results[t.id] ?? {}))).done)).sort((a, b) => a.date.localeCompare(b.date))[0] : undefined;
  const evs = f === 'mine' || f === 'all' ? (S.events ?? []).filter(e => (e.endsAt ?? e.startsAt) >= now) : [];
  const items: { at: string; match?: Match; tour?: Tournament; ev?: ClubEvent }[] = [
    ...ms.map(x => ({ at: x.startsAt, match: x })),
    ...evs.map(e => ({ at: e.startsAt, ev: e })),
    ...(nextTour ? [{ at: nextTour.date + 'T17:00:00.000Z', tour: nextTour }] : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  let lastMon = '';
  const ctx = ruleCtx();
  return html`<div class="head"><h2>Nächste Termine</h2>
    <div class="seg">${filters.map(([k, l]) => html`<button class=${f === k ? 'on' : ''} @click=${() => { U.tf = k; rerender(); }}>${l}</button>`)}</div></div>
    ${isAdmin() ? html`<div class="sync small mut"><span>Ligatermine kommen automatisch aus 3K. Pokalspiele hier anlegen, Vereinstermine für alle (z. B. Jahreshauptversammlung) daneben.</span>
      <span class="rs"><button @click=${() => { U.showForm = !U.showForm; U.evForm = null; rerender(); }}>Spiel anlegen</button>
      <button @click=${() => { U.evForm = U.evForm ? null : newEventForm(); U.showForm = false; rerender(); }}>Vereinstermin anlegen</button></span></div>` : nothing}
    <div class="rs calbar"><button @click=${() => { U.showCal = !U.showCal; rerender(); }}>📅 Spiele in meinen Kalender</button></div>
    ${U.showCal ? calendarPanel() : nothing}
    ${U.showForm ? matchForm() : nothing}
    ${U.evForm ? eventForm() : nothing}
    ${items.length ? items.map(it => {
      if (it.ev) {
        const d = new Date(it.ev.startsAt), mon = MONTHS[d.getMonth()] + ' ' + d.getFullYear();
        const head = mon !== lastMon ? html`<div class="mon">${mon}</div>` : nothing;
        lastMon = mon;
        return html`${head}${eventCard(it.ev, d)}`;
      }
      if (it.tour) {
        const tt = it.tour, d = parseYmd(tt.date), mon = MONTHS[d.getMonth()] + ' ' + d.getFullYear();
        const head = mon !== lastMon ? html`<div class="mon">${mon}</div>` : nothing;
        lastMon = mon;
        return html`${head}${tourCard(tt, d)}`;
      }
      const x = it.match!;
      const t = team(x.teamId), d = new Date(x.startsAt), mon = MONTHS[d.getMonth()] + ' ' + d.getFullYear();
      const roster = S.players.filter(p => !p.archived && p.teams.includes(x.teamId));
      const st = (pid: string) => S.rsvps[x.id + '|' + pid];
      const c = (s: Rsvp) => roster.filter(p => st(p.id) === s).length;
      const y = c('y'), mb = c('m'), n = c('n'), o = roster.length - y - mb - n, need = t?.need ?? 4;
      const mine = m && m.teams.includes(x.teamId) ? st(m.id) ?? null : undefined;
      const cap = canManage(x.teamId), lineup = Object.keys(S.lineup).filter(k => k.startsWith(x.id + '|')).map(k => k.split('|')[1]);
      const up = lineup.map(pid => player(pid)).filter((p): p is NonNullable<typeof p> => !!p), helpers = up.filter(p => !p.teams.includes(x.teamId));
      const issues = cap ? checkLineup(ctx, x.id, lineup, pname, roster.filter(p => st(p.id) === 'n').map(p => p.id)) : [];
      const capNames = roster.filter(p => p.captainOf?.includes(x.teamId)).map(p => p.name);
      const head = mon !== lastMon ? html`<div class="mon">${mon}</div>` : nothing;
      lastMon = mon;
      return html`${head}<article class="m card"><div class="when"><b>${WD[d.getDay()]}</b><span class="num">${dShort(ymd(d))}</span><span>${hm(x.startsAt)}</span></div><div>
        <div class="lg">${x.competition !== 'Liga' ? x.competition + ' · ' : ''}${t?.league} · ${t?.name}</div>
        <h3>${x.home ? 'Heim gegen ' : 'Auswärts bei '}${x.opponent}</h3>
        <div class="loc">${x.venue || (x.home ? 'Heimspielstätte' : '')}${x.address ? ', ' + x.address : ''}</div>
        <div class="bar"><i style="width:${roster.length ? (y / roster.length) * 100 : 0}%"></i><i class="m" style="width:${roster.length ? (mb / roster.length) * 100 : 0}%"></i></div>
        <div class="small"><b class=${y >= need ? 'up' : 'down'}>${y} von ${need} benötigten Spielern zugesagt</b> <span class="mut">· ${mb} vielleicht · ${n} abgesagt · ${o} offen</span></div>
        ${up.length ? html`<div class="small lineup"><b>Aufgestellt (${up.length}):</b> ${up.map(p => p.name + (helpers.includes(p) ? ' (Aushilfe)' : '')).join(', ')}</div>` : nothing}
        ${issuesBlock(issues)}
        <div class="ppl">${roster.map(p => {
          const cls = `chip ${st(p.id) ?? 'o'}${S.lineup?.[x.id + '|' + p.id] ? ' up' : ''}`;
          return cap ? html`<button class="${cls} tap" title="Antwort oder Aufstellung ändern" @click=${() => managePlayer(x, p.id)}>${p.name}</button>`
            : html`<span class=${cls}>${p.name}</span>`;
        })}${helpers.map(p => cap ? html`<button class="chip up tap helper" title="Aushilfe nicht mehr aufstellen" @click=${() => { setLineup(x.id, p.id, false); rerender(); }}>${p.name} · Aushilfe ✕</button>`
          : html`<span class="chip up helper">${p.name} · Aushilfe</span>`)}${cap ? html`<button class="chip o tap" title="Spieler aus einer anderen Mannschaft aufstellen" @click=${() => addHelper(x, ctx, lineup)}>+ Aushilfe</button>` : nothing}</div>
        ${cap ? html`<div class="small mut">Als ${isAdmin() ? 'Admin' : 'Kapitän'}: Namen antippen, um für den Spieler zu- oder abzusagen oder ihn aufzustellen.</div>`
          : capNames.length ? html`<div class="small mut">Kapitän: ${capNames.join(', ')}</div>` : nothing}
        ${mine !== undefined ? html`<div class="rs">${(['y', 'm', 'n'] as Rsvp[]).map(k => html`<button class="${k}${mine === k ? ' on' : ''}" @click=${() => setRsvp(x.id, m!.id, mine === k ? null : k)}>${LABEL[k]}</button>`)}</div>`
          : isDevice() ? html`<div class="rs"><button @click=${() => rsvpOnDevice(x)}>Zu- oder absagen mit PIN</button></div>` : nothing}
        <div class="rs"><button class="lnk" @click=${() => toCalendar(x)}>In Kalender eintragen</button></div>
        ${isAdmin() ? html`<div class="rs"><button class="lnk dang" @click=${async () => { if (await confirm('Termin löschen?', `${x.opponent} am ${dShort(ymd(d))}`, 'Löschen', true)) deleteMatch(x.id); }}>Termin löschen</button></div>` : nothing}
      </div></article>`;
    }) : html`<p class="card">Keine anstehenden Spiele.</p>`}`;
}

// ------------------------------------------------------------------ Vereinstermine für alle
type EvForm = { id: string; title: string; date: string; time: string; end: string; location: string; details: string; rsvp: boolean; edit: boolean };
const newEventForm = (): EvForm => ({ id: uuid(), title: '', date: ymd(new Date()), time: '19:00', end: '', location: '', details: '', rsvp: true, edit: false });
const editEventForm = (e: ClubEvent): EvForm => {
  const d = new Date(e.startsAt), hhmm = (x: Date) => `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
  return { id: e.id, title: e.title, date: ymd(d), time: hhmm(d), end: e.endsAt ? hhmm(new Date(e.endsAt)) : '', location: e.location ?? '', details: e.details ?? '', rsvp: e.rsvp, edit: true };
};
function eventForm() {
  const f = U.evForm as EvForm;
  const inp = (k: keyof EvForm) => (e: Event) => { (f as any)[k] = (e.target as HTMLInputElement).value; };
  const save = async (e: Event) => {
    e.preventDefault();
    if (!f.title.trim()) return toast('Bitte einen Titel eintragen');
    const at = (t: string) => { const [y, mo, d] = f.date.split('-').map(Number), [h, mi] = t.split(':').map(Number); return new Date(y, mo - 1, d, h, mi); };
    const start = at(f.time), end = f.end ? at(f.end) : null;
    if (end && end <= start) return toast('Das Ende muss nach dem Beginn liegen');
    try {
      await saveEvent({ id: f.id, title: f.title.trim(), startsAt: start.toISOString(), endsAt: end?.toISOString() ?? null, location: f.location.trim() || null, details: f.details.trim() || null, rsvp: f.rsvp });
      toast(f.edit ? 'Termin geändert' : 'Termin angelegt'); U.evForm = null; rerender();
    } catch (err) { toast((err as Error).message); }
  };
  return html`<form class="card opt" @submit=${save}><h3>${f.edit ? 'Vereinstermin ändern' : 'Vereinstermin anlegen'}</h3>
    <p class="mut small">Erscheint bei allen Mitgliedern unter Termine.</p>
    <div><label for="et">Titel</label><input type="text" id="et" .value=${f.title} @input=${inp('title')} placeholder="z. B. Jahreshauptversammlung" autocomplete="off"></div>
    <div class="row2"><div><label for="ed">Datum</label><input type="date" id="ed" .value=${f.date} @input=${inp('date')}></div>
      <div><label for="eh">Beginn</label><input type="time" id="eh" .value=${f.time} @input=${inp('time')}></div></div>
    <div><label for="ee">Ende (optional)</label><input type="time" id="ee" .value=${f.end} @input=${inp('end')}></div>
    <div><label for="el">Ort</label><input type="text" id="el" .value=${f.location} @input=${inp('location')} placeholder="z. B. Vereinsheim"></div>
    <div><label for="ex">Beschreibung, Tagesordnung</label><textarea id="ex" rows="6" .value=${f.details} @input=${inp('details')} placeholder="Einladungstext, Tagesordnung, Hinweise …"></textarea></div>
    <div><label>Zu- und Absagen</label><div class="seg sel"><button type="button" class=${f.rsvp ? 'on' : ''} @click=${() => { f.rsvp = true; rerender(); }}>Ja, abfragen</button><button type="button" class=${!f.rsvp ? 'on' : ''} @click=${() => { f.rsvp = false; rerender(); }}>Nur Info</button></div></div>
    <div class="rs"><button class="pri">Speichern</button><button type="button" @click=${() => { U.evForm = null; rerender(); }}>Abbrechen</button></div></form>`;
}

/** Vereinstermin: für alle Mitglieder (ohne Gäste), optional mit Zu-/Absage */
function eventCard(e: ClubEvent, d: Date) {
  const m = me(), all = S.players.filter(p => !p.archived && p.kind !== 'gast');
  const st = (pid: string) => S.eventRsvps?.[e.id + '|' + pid];
  const by = (s: Rsvp) => all.filter(p => st(p.id) === s);
  const y = by('y'), mb = by('m'), n = by('n');
  const mine = m && m.kind !== 'gast' ? st(m.id) ?? null : undefined;
  const onDevice = async () => {
    const pid = await choose('Wer antwortet?', '', all.map(p => ({ v: p.id, l: p.name })), true);
    if (!pid) return;
    const s = await choose(`${player(pid)!.name}: Zusage`, '', [{ v: 'y', l: LABEL.y, cls: 'pri' }, { v: 'm', l: LABEL.m }, { v: 'n', l: LABEL.n }, { v: 'x', l: 'Antwort löschen' }]);
    if (!s) return;
    const pin = await pinPad(`PIN für ${player(pid)!.name}`);
    if (!pin) return;
    try { toast((await setEventRsvpWithPin(e.id, pid, s === 'x' ? null : (s as Rsvp), pin)) === 'ok' ? 'Gespeichert' : 'PIN falsch'); } catch (err) { toast((err as Error).message); }
  };
  const ics = () => downloadIcs({ uid: 'ev-' + e.id, start: d, hours: e.endsAt ? Math.max(0.5, (Date.parse(e.endsAt) - d.getTime()) / 3600e3) : 2, title: e.title,
    location: e.location ?? undefined, description: (e.details ? e.details + '\n\n' : '') + 'DC Alpakas Hille · Vereins-App' }, `${e.title} ${ymd(d)}.ics`.replace(/[^\p{L}\p{N} .-]/gu, ''));
  return html`<article class="m card ecard"><div class="when"><b>${WD[d.getDay()]}</b><span class="num">${dShort(ymd(d))}</span><span>${hm(e.startsAt)}${e.endsAt ? '–' + hm(e.endsAt) : ''}</span></div><div>
    <div class="lg">Vereinstermin · für alle</div>
    <h3>${e.title}</h3>
    ${e.location ? html`<div class="loc">${e.location}</div>` : nothing}
    ${e.details ? html`<p class="edet">${e.details}</p>` : nothing}
    ${e.rsvp ? html`<div class="small"><b>${y.length} zugesagt</b> <span class="mut">· ${mb.length} vielleicht · ${n.length} abgesagt · ${all.length - y.length - mb.length - n.length} offen</span></div>
      ${y.length ? html`<div class="ppl">${y.map(p => html`<span class="chip y">${p.name}</span>`)}${mb.map(p => html`<span class="chip m">${p.name}</span>`)}</div>` : nothing}
      ${mine !== undefined ? html`<div class="rs">${(['y', 'm', 'n'] as Rsvp[]).map(k => html`<button class="${k}${mine === k ? ' on' : ''}" @click=${() => setEventRsvp(e.id, m!.id, mine === k ? null : k)}>${LABEL[k]}</button>`)}</div>`
        : isDevice() ? html`<div class="rs"><button @click=${onDevice}>Zu- oder absagen mit PIN</button></div>` : nothing}` : nothing}
    <div class="rs"><button class="lnk" @click=${ics}>In Kalender eintragen</button>
      ${isAdmin() ? html`<button class="lnk" @click=${() => { U.evForm = editEventForm(e); U.showForm = false; rerender(); scrollTo(0, 0); }}>Bearbeiten</button>
        <button class="lnk dang" @click=${async () => { if (await confirm('Vereinstermin löschen?', `${e.title} am ${dShort(ymd(d))}. Auch alle Zu- und Absagen werden gelöscht.`, 'Löschen', true)) { try { await deleteEvent(e.id); } catch (err) { toast((err as Error).message); } } }}>Löschen</button>` : nothing}</div>
  </div></article>`;
}

/** Karte für das nächste Trainingsturnier: An-/Abmelden direkt hier, Details unter Turniere */
function tourCard(t: Tournament, d: Date) {
  const m = me(), inn = !!m && t.entrants.includes(m.id), open = t.status === 'open';
  const go = () => { U.tv = t.id; U.te = null; location.hash = 'turniere'; };
  return html`<article class="m card tcard"><div class="when"><b>${WD[d.getDay()]}</b><span class="num">${dShort(t.date)}</span><span>Training</span></div><div>
    <div class="lg">Vereinsabend</div>
    <h3>${t.name}</h3>
    <div class="small">${t.entrants.length} angemeldet${inn ? ' · du bist dabei' : ''}${open ? '' : ' · läuft schon'}</div>
    ${t.entrants.length ? html`<div class="ppl">${t.entrants.map(pid => html`<span class="chip y">${pname(pid)}</span>`)}</div>` : nothing}
    <div class="rs">${open && m && m.kind !== 'gast' ? html`<button class=${inn ? '' : 'pri'} @click=${() => tourRegister(t.id, m.id, !inn)}>${inn ? 'Abmelden' : 'Ich bin dabei'}</button>` : nothing}
      <button @click=${go}>Zum Turnier</button></div></div></article>`;
}
