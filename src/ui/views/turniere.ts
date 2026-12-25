import { html, nothing } from 'lit-html';
import {
  autoCfg, boForSize, derive, moveInGroups, occ, freeBoard, planInfo, readyMatches, roundName, suggestBo, table, withEntrant,
  type TMatch, type TourCfg, type Tournament,
} from '../../domain/tournament';
import { avg3, type Rec } from '../../domain/stats';
import { inClubLists,
  S, active, callBoard, createTournament, deleteTournament, isAdmin, me, pname, setResult, tourAddEntrant, tourConfigure, tourGroups, tourRegister, tourRoster,
} from '../../data/store';
import { WD, addDays, dShort, fmt, parseYmd, today, uuid } from '../../lib/util';
import { U, choose, confirm, rerender, toast } from '../core';
import { addGuest } from '../players';
import { liveLine, openLive } from './live';
import { openReport, reportPage } from './statistik';
import { startGame, trainingView } from './training';

const FMT: Record<TourCfg['fmt'], string> = { ko: 'K.-o.-System', grp: 'Gruppen + K.-o.', liga: 'Jeder gegen jeden' };
const BO = [1, 3, 5, 7, 9];
const yr = (s: string) => dShort(s) + parseYmd(s).getFullYear();

function avg90(pid: string) {
  const from = addDays(today(), -90);
  const l: Rec[] = S.games.filter(g => g.type === 'x01' && g.inStats && g.pl[pid] && g.date >= from && inClubLists(pid, g)).map(g => ({ date: g.date, type: 'x01', source: 'train', s: g.pl[pid].summary, y: 0 }));
  const a = avg3(l);
  return Number.isFinite(a) ? a : 0;
}

/** Teilnehmername: im Doppel "Anna & Ben" */
/** Name eines Teilnehmerplatzes: aktueller Spieler (Ersatz berücksichtigt), im Doppel beide, zurückgezogene markiert */
const en = (t: Tournament, id: string | null | undefined) => {
  if (!id) return pname(id);
  const c = t.cfg, partner = c.pairs?.[id];
  const base = partner ? `${pname(occ(c, id))} & ${pname(occ(c, partner))}` : pname(occ(c, id));
  return c.withdrawn?.includes(id) ? `${base} (zurückgezogen)` : base;
};

function seeded(ids: string[], mode: TourCfg['seed'], pairs?: Record<string, string>) {
  const a = [...ids], sc = (x: string) => (pairs?.[x] ? (avg90(x) + avg90(pairs[x])) / 2 : avg90(x));
  if (mode === 'avg') a.sort((x, y) => sc(y) - sc(x));
  else for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const nt = () => (U.nt ??= { name: '', date: today(), dbl: false, fmt: 'ko', groups: 2, adv: 2, start: 501, dout: true, boards: 2, seed: 'avg', stats: true, players: [] as string[], bo: suggestBo(0), touched: false });

/** Einstellungen eines Turniers (Format, Spielmodus, Best of, Boards, Setzliste), genutzt beim Anlegen und Ändern */
function cfgControls(o: any, n: number) {
  if (!o.touched) o.bo = suggestBo(n);
  const sg = (k: string, vals: [unknown, string][]) => html`<div class="seg sel">${vals.map(([v, l]) => html`<button class=${o[k] === v ? 'on' : ''} @click=${() => { o[k] = v; rerender(); }}>${l}</button>`)}</div>`;
  const bs = (k: string, l: string) => html`<div class="borow"><span>${l}</span><div class="seg sel">${BO.map(b => html`<button class=${o.bo[k] === b ? 'on' : ''} @click=${() => { o.bo[k] = b; o.touched = true; rerender(); }}>Bo${b}</button>`)}</div></div>`;
  const rows = o.fmt === 'liga' ? bs('grp', 'Alle Spiele') : html`${o.fmt === 'grp' ? bs('grp', 'Gruppenphase') : nothing}${bs('r', 'Vorrunden')}${bs('qf', 'Viertelfinale')}${bs('sf', 'Halbfinale')}${bs('f', 'Finale')}`;
  return html`<div><label>Format</label>${sg('fmt', Object.entries(FMT))}${n >= 2 ? html`<p class="mut small">${planInfo(o, n)}</p>` : nothing}</div>
      ${o.fmt === 'grp' ? html`<div><label>Gruppen</label>${sg('groups', [[2, '2'], [3, '3'], [4, '4'], [6, '6'], [8, '8']])}</div><div><label>Weiter pro Gruppe</label>${sg('adv', [[1, '1'], [2, '2'], [3, '3'], [4, '4']])}<p class="mut small">Über Kreuz: der Gruppenerste spielt gegen den Letzten der Weitergekommenen aus der anderen Gruppe (1. gegen 2., bei vier Weiterkommenden 1. gegen 4. und 2. gegen 3.). Spieler aus derselben Gruppe treffen sich möglichst nicht gleich in der ersten K.-o.-Runde. Ergibt das kein volles Achtel-, Viertel- oder Halbfinale, rücken die besten Nächstplatzierten nach (z. B. die beiden besten Gruppendritten, verglichen nach Siegquote und Leg-Differenz je Spiel).</p></div>` : nothing}
      <div><label>Spielmodus</label>${sg('start', [[301, '301'], [501, '501'], [701, '701']])}</div><div>${sg('dout', [[true, 'Double Out'], [false, 'Single Out']])}</div>
      <div><label>Legs je Runde (Best of)</label>${rows}
        <p class="mut small">${o.touched ? html`Individuell eingestellt. <button class="lnk" @click=${() => { o.touched = false; rerender(); }}>Vorschlag wiederherstellen</button>`
          : `Vorschlag für ${n} Teilnehmer: ${n <= 8 ? 'Best of 5' : 'Best of 3'}, Halbfinale und Finale Best of 7. Jede Runde lässt sich einzeln ändern.`}</p></div>
      <div><label>Boards</label>${sg('boards', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6']])}</div>
      <div><label>Setzliste</label>${sg('seed', [['avg', 'Nach Ø der letzten 90 Tage'], ['rand', 'Zufällig']])}</div>
      ${o.dbl ? html`<div><label>Statistik</label><p class="mut small">Doppel: Die Spiele werden im Turnier je Team ausgewertet, aber nicht in die persönliche Statistik übernommen.</p></div>`
        : html`<div><label>Statistik</label>${sg('stats', [[true, 'Zählt für die Statistik'], [false, 'Spaßturnier']])}
        ${o.stats === false ? html`<p class="mut small">Die Spiele werden gezählt und im Turnier ausgewertet, fließen aber nicht in die persönliche Statistik ein.</p>` : nothing}</div>`}`;
}
const cfgOf = (o: any): TourCfg => ({ fmt: o.fmt, groups: o.groups, adv: o.adv, bo: { ...o.bo }, start: o.start, dout: o.dout, boards: o.boards, seed: o.seed, stats: o.stats !== false && !o.pairs, ...(o.pairs ? { pairs: { ...o.pairs } } : {}) });
const cfgProblem = (c: TourCfg, n: number) => n < 2 ? 'Mindestens 2 Teilnehmer' : c.fmt === 'grp' && n < c.groups * 2 ? `Für ${c.groups} Gruppen braucht es mindestens ${c.groups * 2} Teilnehmer`
  : c.fmt === 'grp' && Math.floor(n / c.groups) < c.adv ? `Bei ${n} Teilnehmern in ${c.groups} Gruppen können nicht ${c.adv} pro Gruppe weiterkommen` : null;

function newView() {
  const o = nt(), n = o.dbl ? Math.floor(o.players.length / 2) : o.players.length;
  const pairsOf = () => { const r: [string, string][] = []; for (let i = 0; i + 1 < o.players.length; i += 2) r.push([o.players[i], o.players[i + 1]]); return r; };
  const all = active();
  const create = () => {
    if (o.dbl && o.players.length % 2) return toast('Für ein Doppel braucht es eine gerade Spielerzahl');
    const cfg = cfgOf(o), bad = cfgProblem(cfg, n);
    if (bad) return toast(bad);
    let firsts = o.players;
    if (o.dbl) { cfg.pairs = Object.fromEntries(pairsOf()); cfg.stats = false; firsts = pairsOf().map(p => p[0]); }
    const t: Tournament = { id: uuid(), name: o.name.trim() || (o.dbl ? 'Doppelturnier ' : 'Turnier ') + dShort(o.date), date: o.date, cfg, entrants: seeded(firsts, o.seed, cfg.pairs), createdBy: S.who?.player ?? null };
    createTournament(t);
    U.nt = null; U.tv = t.id; rerender();
  };
  return html`<div class="head"><h2>Neues Turnier</h2><button @click=${() => { U.tv = null; rerender(); }}>Abbrechen</button></div>
    <div class="card"><div class="opt">
      <div><label for="tn">Name</label><input type="text" id="tn" .value=${o.name} @input=${(e: Event) => { o.name = (e.target as HTMLInputElement).value; }} placeholder="z. B. Weihnachtsturnier" autocomplete="off"></div>
      <div><label for="td">Datum</label><input type="date" id="td" .value=${o.date} @input=${(e: Event) => { o.date = (e.target as HTMLInputElement).value; }}></div>
      <div><label>Art</label><div class="seg sel">${([[false, 'Einzel'], [true, 'Doppel (2er-Teams)']] as [boolean, string][]).map(([v, l]) => html`<button class=${o.dbl === v ? 'on' : ''} @click=${() => { o.dbl = v; rerender(); }}>${l}</button>`)}</div></div>
      ${cfgControls(o, n)}
      <div><label>${o.dbl ? `Spieler (${o.players.length}) → ${n} Teams` : `Teilnehmer (${n})`}</label>
      ${o.dbl ? html`<p class="mut small">Spieler nacheinander antippen: der 1. und 2. bilden ein Team, der 3. und 4. das nächste usw. Oder alle wählen und zufällig zusammenlosen.</p>` : nothing}
      <div class="seg sel">
        ${all.map(p => html`<button class=${o.players.includes(p.id) ? 'on' : ''} @click=${() => { const i = o.players.indexOf(p.id); if (i >= 0) o.players.splice(i, 1); else o.players.push(p.id); rerender(); }}>${p.name}${p.kind === 'gast' ? ' (Gast)' : ''}</button>`)}
        <button @click=${() => { o.players = n === all.length ? [] : all.map(p => p.id); rerender(); }}>${n === all.length ? 'Keine' : 'Alle'}</button>
        <button @click=${async () => { const id = await addGuest(); if (id) o.players.push(id); rerender(); }} class="addbtn">👤 + Gast</button></div>
      ${o.dbl && o.players.length ? html`<div class="teams">${pairsOf().map(([a, b], i) => html`<span class="chip y">Team ${i + 1}: ${pname(a)} & ${pname(b)}</span>`)}
          ${o.players.length % 2 ? html`<span class="chip o">${pname(o.players[o.players.length - 1])} sucht noch Partner</span>` : nothing}</div>
        <button @click=${() => { for (let i = o.players.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [o.players[i], o.players[j]] = [o.players[j], o.players[i]]; } rerender(); }}>🎲 Teams zufällig zusammenlosen</button>` : nothing}</div>
      <div><button class="pri" @click=${create}>Auslosen und starten</button></div></div></div>`;
}

// ------------------------------------------------------------------ Format ändern (jeder darf)
/** Bearbeitungsfeld für das Format; speichern stellt auf "von Hand" um, laufende Turniere werden neu ausgelost */
function formatEditor(t: Tournament, cur: TourCfg) {
  const e = (U.te ??= { id: t.id, ...structuredClone(cur), stats: cur.stats !== false, dbl: !!cur.pairs, touched: true });
  const n = t.entrants.length, running = t.status !== 'open';
  const save = async () => {
    const cfg = { ...cfgOf(e), auto: false }, bad = running ? cfgProblem(cfg, n) : null;
    if (bad) return toast(bad);
    if (running && !await confirm('Turnier neu auslosen?', 'Mit dem neuen Format werden Gruppen und Spielplan neu ausgelost. Aufgerufene Boards werden zurückgesetzt.', 'Neu auslosen')) return;
    try { await tourConfigure(t.id, cfg, running ? seeded(t.entrants, cfg.seed, cfg.pairs) : null, false); U.te = null; toast('Format geändert'); rerender(); }
    catch (err) { toast((err as Error).message); }
  };
  const back = async () => {
    try { await tourConfigure(t.id, { ...t.cfg, auto: true }, null, false); U.te = null; toast('Format wieder automatisch'); rerender(); }
    catch (err) { toast((err as Error).message); }
  };
  return html`<section class="card opt"><h3>Format ändern</h3>${cfgControls(e, n)}
    <div class="rs"><button class="pri" @click=${save}>${running ? 'Übernehmen und neu auslosen' : 'Übernehmen'}</button>
      ${!running && !t.cfg.auto ? html`<button @click=${back}>Wieder automatisch</button>` : nothing}
      <button @click=${() => { U.te = null; rerender(); }}>Abbrechen</button></div></section>`;
}

// ------------------------------------------------------------------ Anmeldung (offenes Turnier)
function openView(t: Tournament) {
  const n = t.entrants.length, cfg = t.cfg.auto ? autoCfg(n, t.cfg) : t.cfg, mine = me();
  const inList = (pid: string) => t.entrants.includes(pid);
  const others = active().filter(p => !inList(p.id));
  const start = async () => {
    const bad = cfgProblem(cfg, n);
    if (bad) return toast(bad);
    if (!await confirm(`${t.name} starten?`, `${n} Teilnehmer · ${FMT[cfg.fmt]} · ${planInfo(cfg, n)}. Danach ist die Anmeldung geschlossen.`, 'Auslosen und starten')) return;
    try { await tourConfigure(t.id, cfg, seeded(t.entrants, cfg.seed), true); U.te = null; toast('Turnier gestartet, viel Erfolg!'); rerender(); }
    catch (e) { toast((e as Error).message); }
  };
  return html`<div class="head"><div><button class="lnk" @click=${() => { U.tv = null; U.te = null; rerender(); }}>← Alle Turniere</button><h2>${t.name}</h2>
      <div class="mut small">${WD[parseYmd(t.date).getDay()]}, ${yr(t.date)} · Anmeldung offen</div></div></div>
    ${mine && mine.kind !== 'gast' ? html`<div class="card regme ${inList(mine.id) ? 'in' : ''}">
      <div><b>${inList(mine.id) ? 'Du bist angemeldet.' : 'Bist du dabei?'}</b><div class="mut small">Anmelden geht vorher am Handy oder am Abend am Vereinstablet.</div></div>
      <button class=${inList(mine.id) ? '' : 'pri'} @click=${() => tourRegister(t.id, mine.id, !inList(mine.id))}>${inList(mine.id) ? 'Abmelden' : 'Ich bin dabei'}</button></div>` : nothing}
    <section class="card ts"><h3>Angemeldet (${n})</h3>
      ${n ? html`<div class="ppl">${t.entrants.map(pid => html`<button class="chip y tap" title="Abmelden" @click=${() => tourRegister(t.id, pid, false)}>${pname(pid)} ✕</button>`)}</div>`
        : html`<p class="mut small">Noch niemand angemeldet.</p>`}
      <h3 style="margin-top:14px">Weitere anmelden</h3>
      <div class="seg sel">${others.map(p => html`<button @click=${() => tourRegister(t.id, p.id, true)}>+ ${p.name}${p.kind === 'gast' ? ' (Gast)' : ''}</button>`)}
        <button @click=${async () => { const id = await addGuest(); if (id) tourRegister(t.id, id, true); }} class="addbtn">👤 + Gast</button></div>
      <p class="mut small">Jeder kann hier sich und andere an- und abmelden, z. B. am Abend am Vereinstablet.</p></section>
    <section class="card ts"><h3>Turnierform</h3>
      <p><b>${FMT[cfg.fmt]}</b> · ${planInfo(cfg, n)}<br><span class="mut small">${t.cfg.auto ? 'Automatisch nach Anmeldungen: unter 8 jeder gegen jeden, ab 8 Gruppen mit K.-o.-Runde.' : 'Von Hand eingestellt.'}
        ${cfg.start} ${cfg.dout ? 'Double Out' : 'Single Out'} · ${cfg.fmt === 'liga' ? `Bo${cfg.bo.grp}` : `Gruppen Bo${cfg.bo.grp}, Halbfinale Bo${cfg.bo.sf}, Finale Bo${cfg.bo.f}`} · ${cfg.boards} Boards</span></p>
      ${U.te?.id === t.id ? formatEditor(t, cfg) : html`<button @click=${() => { U.te = null; formatEditor(t, cfg); rerender(); }}>Format ändern</button>`}</section>
    <p><button class="pri wide" ?disabled=${n < 2} @click=${start}>Auslosen und starten</button></p>
    ${isAdmin() ? html`<p><button class="dang" @click=${async () => { if (await confirm(`${t.name} löschen?`, 'Das Turnier und die Anmeldungen werden entfernt.', 'Löschen', true)) { deleteTournament(t.id); U.tv = null; rerender(); } }}>Turnier löschen</button></p>` : nothing}`;
}

/** Gruppen nach dem Auslosen ändern: Spieler in eine andere Gruppe schieben oder mit jemandem tauschen */
async function moveDlg(t: Tournament, pid: string, groups: string[][]) {
  const res = new Map(Object.entries(S.results[t.id] ?? {})), from = groups.findIndex(G => G.includes(pid)), L = 'ABCDEFGH';
  const opts = [
    ...groups.map((G, gi) => ({ v: 'g' + gi, l: `→ in Gruppe ${L[gi]} (${G.length} Spieler)` })).filter((_, gi) => gi !== from),
    ...groups.flatMap((G, gi) => gi === from ? [] : G.map(p => ({ v: 's' + p, l: `⇄ tauschen mit ${en(t, p)} (${L[gi]})` }))),
  ];
  const v = await choose(`${en(t, pid)} (Gruppe ${L[from]})`, 'Verschieben ändert die Gruppengrößen, Tauschen lässt sie gleich. Geht nur, solange beide noch kein Gruppenspiel gespielt haben.', opts, true);
  if (!v) return;
  const r = moveInGroups(t, res, pid, v.startsWith('g') ? { group: Number(v.slice(1)) } : { swap: v.slice(1) });
  if ('error' in r) return toast(r.error);
  try { await tourGroups(t, r.cfg); toast('Gruppen geändert'); rerender(); } catch (e) { toast((e as Error).message); }
}

/** Laufendes Turnier: Teilnehmer zurückziehen (alle Spiele 0:x) oder Spieler ersetzen (Ergebnisse bleiben am Platz) */
function rosterSection(t: Tournament) {
  const c = t.cfg, wd = c.withdrawn ?? [], subs = c.subs ?? {};
  const inside = new Set([...t.entrants, ...Object.values(c.pairs ?? {}), ...Object.values(subs)]);
  const replace = async (slot: string) => {
    let who = slot;
    if (c.pairs?.[slot]) {
      const w = await choose('Wen ersetzen?', en(t, slot), [{ v: slot, l: pname(occ(c, slot)) }, { v: c.pairs[slot], l: pname(occ(c, c.pairs[slot])) }], true);
      if (!w) return; who = w;
    }
    const cur = occ(c, who);
    const opts = active().filter(p => !inside.has(p.id)).map(p => ({ v: p.id, l: p.name + (p.kind === 'gast' ? ' (Gast)' : '') }));
    const v = await choose(`Ersatz für ${pname(cur)}`, 'Bisherige Ergebnisse bleiben stehen. Ab jetzt spielt der neue Spieler auf diesem Platz, mit eigener Statistik.', [...opts, { v: '+gast', l: '+ Gast' }], true);
    const nid = v === '+gast' ? await addGuest() : v;
    if (!nid) return;
    try { await tourRoster(t, wd, { ...subs, [cur]: nid }); toast(`${pname(nid)} spielt für ${pname(cur)}`); rerender(); } catch (e) { toast((e as Error).message); }
  };
  const withdraw = async (slot: string, on: boolean) => {
    if (on && !await confirm(`${en(t, slot)} zurückziehen?`, 'Alle Spiele dieses Teilnehmers werden 0:x verloren gewertet, auch schon gespielte. Offene Spiele gegen ihn gewinnt der Gegner kampflos (w.o.). Die Statistik der gespielten Spiele bleibt beim Spieler.', 'Zurückziehen', true)) return;
    try { await tourRoster(t, on ? [...wd, slot] : wd.filter(x => x !== slot), subs); toast(on ? 'Zurückgezogen' : 'Wieder im Turnier'); rerender(); } catch (e) { toast((e as Error).message); }
  };
  return html`<details class="card ts roster"><summary><b>Teilnehmer verwalten</b> <span class="mut small">· zurückziehen oder ersetzen</span></summary>
    ${t.entrants.map(slot => html`<div class="prow"><span class=${wd.includes(slot) ? 'mut' : ''}>${en(t, slot)}${Object.keys(subs).some(k => k === slot || k === c.pairs?.[slot]) ? html` <span class="mut small">(Ersatz)</span>` : nothing}</span>
      <span class="rs">${wd.includes(slot) ? html`<button @click=${() => withdraw(slot, false)}>Zurücknehmen</button>`
        : html`<button @click=${() => replace(slot)}>Ersetzen</button><button class="lnk dang" @click=${() => withdraw(slot, true)}>Zurückziehen</button>`}</span></div>`)}
  </details>`;
}

/** Laufendes Turnier: Spieler nachtragen (im Doppel ein ganzes Team) */
async function addLate(t: Tournament) {
  const res = new Map(Object.entries(S.results[t.id] ?? {}));
  const inside = new Set([...t.entrants, ...Object.values(t.cfg.pairs ?? {})]);
  const pick = async (title: string, skip?: string) => {
    const opts = active().filter(p => !inside.has(p.id) && p.id !== skip).map(p => ({ v: p.id, l: p.name + (p.kind === 'gast' ? ' (Gast)' : '') }));
    const v = await choose(title, 'Kommt hinten in die Setzliste. Schon gespielte Ergebnisse bleiben erhalten.', [...opts, { v: '+gast', l: '+ Gast' }], true);
    return v === '+gast' ? addGuest() : v;
  };
  const pid = await pick(t.cfg.pairs ? 'Team nachtragen: 1. Spieler' : 'Spieler nachtragen');
  if (!pid) return;
  const partner = t.cfg.pairs ? await pick(`Partner für ${pname(pid)}`, pid) : undefined;
  if (t.cfg.pairs && !partner) return;
  const r = withEntrant(t, res, pid, partner ?? undefined);
  if ('error' in r) return toast(r.error);
  const v = derive(r.t, res), n = v.matches.filter(m => !m.bye && (m.a === pid || m.b === pid)).length;
  if (!await confirm(`${en(r.t, pid)} nachtragen?`, t.cfg.fmt === 'ko' ? 'Spielt das bisherige Freilos.'
    : `Kommt in ${t.cfg.fmt === 'liga' ? 'die Tabelle' : 'Gruppe ' + 'ABCDEFGH'[v.groups!.findIndex(G => G.includes(pid))]} und hat ${n} Spiele. Für die anderen dort kommt je ein Spiel dazu.`, 'Nachtragen')) return;
  tourAddEntrant(t, pid, partner ?? undefined);
  toast(`${en(r.t, pid)} ist nachgetragen`);
  rerender();
}

async function enterResult(t: Tournament, m: TMatch) {
  const k = (m.bo + 1) / 2, opts: [number, number][] = [];
  for (let l = 0; l < k; l++) opts.push([k, l]);
  for (let l = k - 1; l >= 0; l--) opts.push([l, k]);
  const v = await choose('Ergebnis eintragen', `${en(t, m.a)} gegen ${en(t, m.b)} · Best of ${m.bo}`, opts.map(([x, y]) => ({ v: `${x}-${y}`, l: `${x}:${y}` })), true);
  if (!v) return;
  const [x, y] = v.split('-').map(Number);
  setResult(t.id, m.key, m.a!, m.b!, x, y);
}

function detailView(t: Tournament) {
  if (t.status === 'open') return openView(t);
  const v = derive(t, new Map(Object.entries(S.results[t.id] ?? {}))), ready = readyMatches(v), fb = freeBoard(v, t.cfg.boards);
  // Gruppen ändern: bis die K.-o.-Runde begonnen hat (wer schon gespielt hat, prüft moveInGroups)
  const canMove = t.cfg.fmt === 'grp' && !v.matches.some(m => m.stage === 'k' && m.win && !m.bye);
  const stn = (m: TMatch) => m.stage === 'g' ? (t.cfg.fmt === 'liga' ? 'Liga' : 'Gruppe ' + 'ABCDEFGH'[m.g!]) : roundName(m.size!);
  const play = async (m: TMatch) => {
    if (S.cur) return toast('Auf diesem Gerät läuft schon ein Spiel');
    // Ausbullen: wer gewinnt, wirft das erste Leg an (danach abwechselnd)
    const first = await choose('Ausbullen', `${en(t, m.a)} gegen ${en(t, m.b)}: Wer hat das Ausbullen gewonnen und beginnt?`,
      [{ v: m.a!, l: en(t, m.a) }, { v: m.b!, l: en(t, m.b) }], true);
    if (!first) return;
    const slots: [string, string] = first === m.a ? [m.a!, m.b!] : [m.b!, m.a!];
    const pids = slots.map(s => occ(t.cfg, s));
    if (!m.board && fb) callBoard(t.id, m.key, fb, m.a!, m.b!);
    startGame('x01', { start: t.cfg.start, legs: (m.bo + 1) / 2, dout: t.cfg.dout, bull51: true }, pids, { id: t.id, matchKey: m.key, slots },
      t.cfg.stats !== false && !t.cfg.pairs, Object.fromEntries(slots.map((s, i) => [pids[i], en(t, s)])));
    scrollTo(0, 0); rerender();   // Turnierspiel bleibt im Reiter Turniere
  };
  const row = (m: TMatch) => { const lv = S.live.find(l => l.tournamentId === t.id && l.matchKey === m.key); return html`<div class="mr"><div><div class="lg">${stn(m)} · Bo${m.bo}${m.board ? ' · Board ' + m.board : ''}</div><b>${en(t, m.a)}</b> gegen <b>${en(t, m.b)}</b>
    ${lv ? html`<button class="livebadge" @click=${() => openLive(lv.id)}><span class="livedot"></span> LIVE · ${liveLine(lv.g)}</button>` : nothing}</div>
    <div class="rs">${m.board ? nothing : html`<button ?disabled=${!fb} @click=${() => callBoard(t.id, m.key, fb!, m.a!, m.b!)}>Aufrufen</button>`}
    ${lv ? nothing : html`<button class="pri" @click=${() => play(m)}>Hier zählen</button>`}<button @click=${() => enterResult(t, m)}>Ergebnis</button></div></div>`; };
  const called = ready.filter(m => m.board).sort((a, b) => a.board! - b.board!), wait = ready.filter(m => !m.board);
  const ko = v.matches.filter(m => m.stage === 'k'), R = ko.length ? Math.max(...ko.map(m => m.r)) + 1 : 0;
  // Turnierstatistik aus den hier gezählten Spielen
  const ag: Record<string, { pts: number; darts: number; hi: number; n180: number }> = {};
  for (const g of S.games.filter(x => x.tournamentId === t.id)) for (const [p, x] of Object.entries(g.pl)) {
    const s = x.summary as any, a = (ag[p] ??= { pts: 0, darts: 0, hi: 0, n180: 0 });
    a.pts += s.pts; a.darts += s.darts; a.hi = Math.max(a.hi, s.hi); a.n180 += s.n180;
  }
  const rows = Object.entries(ag).filter(([, a]) => a.darts).sort((x, y) => y[1].pts / y[1].darts - x[1].pts / x[1].darts);
  const canDelete = isAdmin() || t.createdBy === S.who?.player;
  // Gespieltes Spiel antippen → ausführliche Auswertung (nur in der App gezählte Spiele haben Aufnahmen)
  const gid = (m: TMatch) => (m.win && !m.bye && !m.wo ? S.results[t.id]?.[m.key]?.gameId : null) || null;
  /** 3-Dart-Durchschnitt eines Teilnehmers in diesem Spiel (nur bei in der App gezählten Spielen) */
  const avg = (m: TMatch, slot: string | null | undefined) => {
    const id = gid(m), g = id ? S.games.find(x => x.id === id) : null;
    if (!g || !slot) return null;
    const s = g.pl[occ(t.cfg, slot)]?.summary as { pts?: number; darts?: number } | undefined;
    return s?.darts ? (s.pts! / s.darts) * 3 : null;
  };
  const avgTag = (m: TMatch, slot: string | null | undefined) => { const a = avg(m, slot); return a == null ? nothing : html` <span class="avg">Ø ${fmt(a)}</span>`; };
  const rep = (m: TMatch) => {
    const r = S.results[t.id]?.[m.key], id = gid(m)!;
    const g = S.games.find(x => x.id === id), pids = g ? Object.keys(g.pl) : [];
    const names: Record<string, string> = {};
    if (r?.pa && r?.pb) for (const p of pids) names[p] = en(t, occ(t.cfg, r.pa) === p ? r.pa : occ(t.cfg, r.pb) === p ? r.pb : p);
    U.repFrom = `${t.name} · ${stn(m)}`;
    void openReport(id, names);
  };
  return html`<div class="head"><div><button class="lnk" @click=${() => { U.tv = null; rerender(); }}>← Alle Turniere</button><h2>${t.name}</h2>
      <div class="mut small">${yr(t.date)} · ${t.cfg.pairs ? 'Doppel · ' : t.cfg.stats === false ? 'Spaßturnier · ' : ''}${FMT[t.cfg.fmt]} · ${t.cfg.start} ${t.cfg.dout ? 'Double Out' : 'Single Out'} · ${t.entrants.length} ${t.cfg.pairs ? 'Teams' : 'Teilnehmer'} · ${t.cfg.boards} Board${t.cfg.boards > 1 ? 's' : ''}</div></div></div>
    ${!v.matches.some(m => m.win && !m.bye) ? (U.te?.id === t.id ? formatEditor(t, t.cfg)
      : html`<p><button @click=${() => { U.te = null; formatEditor(t, t.cfg); rerender(); }}>Format ändern</button> <span class="mut small">möglich, bis das erste Ergebnis eingetragen ist</span></p>`) : nothing}
    ${v.done ? html`<div class="champ card"><span>Turniersieger</span><div class="num">${en(t, v.champ)}</div></div>` : nothing}
    ${ready.length ? html`<section class="card ts"><h3>An den Boards</h3>${called.length ? called.map(row) : html`<p class="mut small">Noch kein Spiel aufgerufen. „Aufrufen“ teilt das nächste freie Board zu.</p>`}
      <h3 style="margin-top:16px">Spielbereit (${wait.length})</h3>${wait.length ? wait.map(row) : html`<p class="mut small">Alle bereiten Spiele sind aufgerufen.</p>`}</section>` : nothing}
    ${v.groups ? html`<div class="grps">${v.groups.map((G, gi) => html`<section class="card ts"><h3>${t.cfg.fmt === 'liga' ? 'Tabelle' : 'Gruppe ' + 'ABCDEFGH'[gi]} <span class="mut small">· Bo${t.cfg.bo.grp}</span></h3>
      <table class="t"><thead><tr><th>Spieler</th><th class="r">Sp</th><th class="r">Siege</th><th class="r">Legs</th></tr></thead>
      <tbody>${table(v.matches, G, gi).map((r, i) => html`<tr class=${t.cfg.fmt === 'grp' && i < t.cfg.adv ? 'q' : v.lucky?.includes(r.p) ? 'q lucky' : ''}><td>${i + 1}. ${canMove ? html`<button class="lnk mv" title="In andere Gruppe verschieben oder tauschen" @click=${() => moveDlg(t, r.p, v.groups!)}>${en(t, r.p)} ⇄</button>` : en(t, r.p)}</td><td class="r">${r.sp}</td><td class="r">${r.w}</td><td class="r">${r.lf}:${r.la}</td></tr>`)}</tbody></table>
      <details ?open=${v.done}><summary>Alle Spiele</summary>${v.matches.filter(m => m.stage === 'g' && m.g === gi).map(m => gid(m)
        ? html`<button class="gm1 lnkrow" title="Spielstatistik anzeigen" @click=${() => rep(m)}><span>${en(t, m.a)}${avgTag(m, m.a)} – ${en(t, m.b)}${avgTag(m, m.b)}</span><b>${m.la}:${m.lb} ›</b></button>`
        : html`<div class="gm1"><span>${en(t, m.a)} – ${en(t, m.b)}</span><b>${m.win ? `${m.la}:${m.lb}${m.wo ? ' w.o.' : ''}` : '–'}</b></div>`)}</details></section>`)}</div>
      ${v.lucky?.length ? html`<p class="mut small">Hervorgehoben: weiter in die K.-o.-Runde. ↗ = rückt als bester Nächstplatzierter nach, damit das ${v.koSize === 16 ? 'Achtelfinale' : v.koSize === 8 ? 'Viertelfinale' : 'Halbfinale'} voll wird${v.matches.some(m => m.stage === 'g' && !m.win) ? ' (Stand jetzt, noch nicht alle Gruppenspiele gespielt)' : ''}.</p>` : nothing}` : nothing}
    ${R ? html`<section class="card ts"><h3>K.-o.-Runde</h3><div class="brk">${Array.from({ length: R }, (_, r) => {
      const ms = ko.filter(m => m.r === r).sort((a, b) => a.i - b.i);
      return html`<div class="rd"><div class="lg">${roundName(ms[0].size!)} · Bo${boForSize(t.cfg, ms[0].size!)}</div><div class="rdm">${ms.map(m => html`<div class="bm ${m.bye ? 'bye' : ''} ${gid(m) ? 'has' : ''}" title=${gid(m) ? 'Spielstatistik anzeigen' : ''} @click=${() => gid(m) && rep(m)}>
        ${(['a', 'b'] as const).map(s => html`<div class=${m.win && m.win === m[s] ? 'w' : ''}><span>${m.bye && !m[s] ? html`<span class="mut">Freilos</span>` : m[s] ? html`${en(t, m[s])}${avgTag(m, m[s])}` : html`<span class="mut">offen</span>`}</span><b>${m.win && !m.bye ? (s === 'a' ? m.la : m.lb) : ''}${m.wo && m.win !== m[s] ? html` <small class="mut">w.o.</small>` : ''}</b></div>`)}</div>`)}</div></div>`;
    })}</div></section>` : t.cfg.fmt === 'grp' ? html`<p class="mut small">Die K.-o.-Runde wird automatisch ausgelost, sobald alle Gruppenspiele gespielt sind: Gruppensieger gegen Zweite einer anderen Gruppe.</p>` : nothing}
    <section class="card ts"><h3>Turnierstatistik</h3>
      ${rows.length ? html`<table class="t"><thead><tr><th>Spieler</th><th class="r">3-Dart-Ø</th><th class="r">Highfinish</th><th class="r">180er</th></tr></thead>
        <tbody>${rows.map(([p, a]) => html`<tr><td>${t.cfg.pairs ? en(t, p) : pname(p)}</td><td class="r">${fmt((a.pts / a.darts) * 3)}</td><td class="r">${a.hi || '–'}</td><td class="r">${a.n180}</td></tr>`)}</tbody></table>` : nothing}
      <p class="mut small">Gespielte Spiele in den Gruppen und im K.-o.-Baum antippen für die ausführliche Spielstatistik. Enthält nur Spiele, die in der App gezählt wurden. ${t.cfg.pairs ? 'Doppel: ausgewertet je Team, nicht in der persönlichen Statistik.' : t.cfg.stats === false ? 'Spaßturnier: Sie zählen nicht in die persönliche Statistik.' : 'Sie zählen auch in die persönliche Statistik.'}</p></section>
    ${v.done ? nothing : rosterSection(t)}
    ${v.done ? nothing : html`<p><button @click=${() => addLate(t)}>+ ${t.cfg.pairs ? 'Team' : 'Spieler'} nachtragen</button> <span class="mut small">${t.cfg.fmt === 'ko' ? 'im K.-o.-System nur auf ein freies Freilos' : 'bis die K.-o.-Runde beginnt'}</span></p>`}
    ${canDelete ? html`<p><button class="dang" @click=${async () => { if (await confirm(`${t.name} löschen?`, 'Turnierbaum und Ergebnisse werden entfernt. Gezählte Spiele bleiben in der persönlichen Statistik.', 'Löschen', true)) { deleteTournament(t.id); U.tv = null; rerender(); } }}>Turnier löschen</button></p>` : nothing}`;
}

const isDone = (x: Tournament) => x.status !== 'open' && derive(x, new Map(Object.entries(S.results[x.id] ?? {}))).done;
/** Anmeldung offen → laufend → gespielt, jeweils neueste zuerst */
const tsorted = () => {
  const rank = (x: Tournament) => (x.status === 'open' ? 0 : isDone(x) ? 2 : 1);
  return S.tournaments.map(t => [rank(t), t] as const).sort((a, b) => a[0] - b[0] || (a[1].date < b[1].date ? 1 : -1)).map(x => x[1]);
};

export function turniereView() {
  // laufendes Turnierspiel (und sein Ergebnis) wird hier gezählt, nicht unter Training
  if ((S.cur?.tournament && !U.result) || (U.result as { g?: { tournament?: unknown } } | null)?.g?.tournament) return trainingView();
  if (U.tv === 'new') return newView();
  const t = U.tv && S.tournaments.find(x => x.id === U.tv);
  if (t && U.rep) return reportPage('Zurück zum Turnier', U.repFrom ?? '');
  if (t) return detailView(t);
  return html`<div class="head"><h2>Turniere</h2><button class="pri" @click=${() => { U.nt = null; U.tv = 'new'; rerender(); }}>Neues Turnier</button></div>
    ${S.tournaments.length ? tsorted().map((t, i, arr) => {
      // Überschrift vor dem ersten abgeschlossenen Turnier: alle gespielten Turniere bleiben dauerhaft abrufbar
      const head = isDone(t) && (i === 0 || !isDone(arr[i - 1])) ? html`<h3 class="h3" style="margin-top:18px">Gespielte Turniere (${arr.filter(isDone).length})</h3>` : nothing;
      return html`${head}${tcard(t)}`;
    }) : html`<p class="card">Noch keine Turniere.</p>`}`;
}
function tcard(t: Tournament) {
  {
      if (t.status === 'open') {
        const mine = me(), inn = !!mine && t.entrants.includes(mine.id);
        return html`<button class="card tl open" @click=${() => { U.tv = t.id; U.te = null; U.rep = null; rerender(); }}><div class="lg">${WD[parseYmd(t.date).getDay()]}, ${yr(t.date)} · Anmeldung offen</div>
          <h3>${t.name}</h3><div class="mut small">${t.entrants.length} angemeldet${inn ? ' · du bist dabei' : ''}</div></button>`;
      }
      const v = derive(t, new Map(Object.entries(S.results[t.id] ?? {})));
      return html`<button class="card tl" @click=${() => { U.tv = t.id; U.te = null; U.rep = null; rerender(); }}><div class="lg">${WD[parseYmd(t.date).getDay()]}, ${yr(t.date)} · ${t.cfg.pairs ? 'Doppel · ' : t.cfg.stats === false ? 'Spaßturnier · ' : ''}${FMT[t.cfg.fmt]} · ${t.entrants.length} ${t.cfg.pairs ? 'Teams' : 'Teilnehmer'}</div>
        <h3>${t.name}</h3><div class="mut small">${v.done ? 'Sieger: ' + en(t, v.champ) : `Läuft · ${v.matches.filter(m => m.win && !m.bye).length} Spiele gespielt`}</div></button>`;
  }
}
