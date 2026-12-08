import { html, nothing } from 'lit-html';
import {
  boForSize, derive, freeBoard, readyMatches, roundName, suggestBo, table,
  type TMatch, type TourCfg, type Tournament,
} from '../../domain/tournament';
import { avg3, type Rec } from '../../domain/stats';
import {
  S, active, callBoard, createTournament, deleteTournament, isAdmin, pname, setResult,
} from '../../data/store';
import { WD, addDays, dShort, fmt, parseYmd, today, uuid } from '../../lib/util';
import { U, choose, confirm, rerender, toast } from '../core';
import { addGuest } from '../players';
import { startGame } from './training';

const FMT: Record<TourCfg['fmt'], string> = { ko: 'K.-o.-System', grp: 'Gruppen + K.-o.', liga: 'Jeder gegen jeden' };
const BO = [1, 3, 5, 7, 9];
const yr = (s: string) => dShort(s) + parseYmd(s).getFullYear();

function avg90(pid: string) {
  const from = addDays(today(), -90);
  const l: Rec[] = S.games.filter(g => g.type === 'x01' && g.pl[pid] && g.date >= from).map(g => ({ date: g.date, type: 'x01', source: 'train', s: g.pl[pid].summary, y: 0 }));
  const a = avg3(l);
  return Number.isFinite(a) ? a : 0;
}

function seeded(ids: string[], mode: TourCfg['seed']) {
  const a = [...ids];
  if (mode === 'avg') a.sort((x, y) => avg90(y) - avg90(x));
  else for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

const nt = () => (U.nt ??= { name: '', date: today(), fmt: 'ko', groups: 2, adv: 2, start: 501, dout: true, boards: 2, seed: 'avg', players: [] as string[], bo: suggestBo(0), touched: false });

function newView() {
  const o = nt(), n = o.players.length;
  if (!o.touched) o.bo = suggestBo(n);
  const sg = (k: string, vals: [unknown, string][]) => html`<div class="seg sel">${vals.map(([v, l]) => html`<button class=${o[k] === v ? 'on' : ''} @click=${() => { o[k] = v; rerender(); }}>${l}</button>`)}</div>`;
  const bs = (k: string, l: string) => html`<div class="borow"><span>${l}</span><div class="seg sel">${BO.map(b => html`<button class=${o.bo[k] === b ? 'on' : ''} @click=${() => { o.bo[k] = b; o.touched = true; rerender(); }}>Bo${b}</button>`)}</div></div>`;
  const rows = o.fmt === 'liga' ? bs('grp', 'Alle Spiele') : html`${o.fmt === 'grp' ? bs('grp', 'Gruppenphase') : nothing}${bs('r', 'Vorrunden')}${bs('qf', 'Viertelfinale')}${bs('sf', 'Halbfinale')}${bs('f', 'Finale')}`;
  const all = active();
  const create = () => {
    if (n < 2) return toast('Mindestens 2 Teilnehmer');
    if (o.fmt === 'grp' && n < o.groups * 2) return toast(`Für ${o.groups} Gruppen braucht es mindestens ${o.groups * 2} Teilnehmer`);
    const cfg: TourCfg = { fmt: o.fmt, groups: o.groups, adv: o.adv, bo: { ...o.bo }, start: o.start, dout: o.dout, boards: o.boards, seed: o.seed };
    const t: Tournament = { id: uuid(), name: o.name.trim() || 'Turnier ' + dShort(o.date), date: o.date, cfg, entrants: seeded(o.players, o.seed), createdBy: S.who?.player ?? null };
    createTournament(t);
    U.nt = null; U.tv = t.id; rerender();
  };
  return html`<div class="head"><h2>Neues Turnier</h2><button @click=${() => { U.tv = null; rerender(); }}>Abbrechen</button></div>
    <div class="card"><div class="opt">
      <div><label for="tn">Name</label><input type="text" id="tn" .value=${o.name} @input=${(e: Event) => { o.name = (e.target as HTMLInputElement).value; }} placeholder="z. B. Weihnachtsturnier" autocomplete="off"></div>
      <div><label for="td">Datum</label><input type="date" id="td" .value=${o.date} @input=${(e: Event) => { o.date = (e.target as HTMLInputElement).value; }}></div>
      <div><label>Format</label>${sg('fmt', Object.entries(FMT))}</div>
      ${o.fmt === 'grp' ? html`<div><label>Gruppen</label>${sg('groups', [[2, '2'], [4, '4']])}</div><div><label>Weiter pro Gruppe</label>${sg('adv', [[1, '1'], [2, '2']])}</div>` : nothing}
      <div><label>Spielmodus</label>${sg('start', [[301, '301'], [501, '501'], [701, '701']])}</div><div>${sg('dout', [[true, 'Double Out'], [false, 'Single Out']])}</div>
      <div><label>Legs je Runde (Best of)</label>${rows}
        <p class="mut small">${o.touched ? html`Individuell eingestellt. <button class="lnk" @click=${() => { o.touched = false; rerender(); }}>Vorschlag wiederherstellen</button>`
          : `Vorschlag für ${n} Teilnehmer: ${n <= 8 ? 'Best of 5' : 'Best of 3'}, Halbfinale und Finale Best of 7. Jede Runde lässt sich einzeln ändern.`}</p></div>
      <div><label>Boards</label>${sg('boards', [[1, '1'], [2, '2'], [3, '3'], [4, '4']])}</div>
      <div><label>Setzliste</label>${sg('seed', [['avg', 'Nach Ø der letzten 90 Tage'], ['rand', 'Zufällig']])}</div>
      <div><label>Teilnehmer (${n})</label><div class="seg sel">
        ${all.map(p => html`<button class=${o.players.includes(p.id) ? 'on' : ''} @click=${() => { const i = o.players.indexOf(p.id); if (i >= 0) o.players.splice(i, 1); else o.players.push(p.id); rerender(); }}>${p.name}${p.kind === 'gast' ? ' (Gast)' : ''}</button>`)}
        <button @click=${() => { o.players = n === all.length ? [] : all.map(p => p.id); rerender(); }}>${n === all.length ? 'Keine' : 'Alle'}</button>
        <button @click=${async () => { const id = await addGuest(); if (id) o.players.push(id); rerender(); }}>+ Gast</button></div></div>
      <div><button class="pri" @click=${create}>Auslosen und starten</button></div></div></div>`;
}

async function enterResult(t: Tournament, m: TMatch) {
  const k = (m.bo + 1) / 2, opts: [number, number][] = [];
  for (let l = 0; l < k; l++) opts.push([k, l]);
  for (let l = k - 1; l >= 0; l--) opts.push([l, k]);
  const v = await choose('Ergebnis eintragen', `${pname(m.a)} gegen ${pname(m.b)} · Best of ${m.bo}`, opts.map(([x, y]) => ({ v: `${x}-${y}`, l: `${x}:${y}` })), true);
  if (!v) return;
  const [x, y] = v.split('-').map(Number);
  setResult(t.id, m.key, m.a!, m.b!, x, y);
}

function detailView(t: Tournament) {
  const v = derive(t, new Map(Object.entries(S.results[t.id] ?? {}))), ready = readyMatches(v), fb = freeBoard(v, t.cfg.boards);
  const stn = (m: TMatch) => m.stage === 'g' ? (t.cfg.fmt === 'liga' ? 'Liga' : 'Gruppe ' + 'ABCD'[m.g!]) : roundName(m.size!);
  const play = (m: TMatch) => {
    if (S.cur) return toast('Auf diesem Gerät läuft schon ein Spiel');
    if (!m.board && fb) callBoard(t.id, m.key, fb, m.a!, m.b!);
    startGame('x01', { start: t.cfg.start, legs: (m.bo + 1) / 2, dout: t.cfg.dout }, [m.a!, m.b!], { id: t.id, matchKey: m.key });
    location.hash = 'training';
  };
  const row = (m: TMatch) => html`<div class="mr"><div><div class="lg">${stn(m)} · Bo${m.bo}${m.board ? ' · Board ' + m.board : ''}</div><b>${pname(m.a)}</b> gegen <b>${pname(m.b)}</b></div>
    <div class="rs">${m.board ? nothing : html`<button ?disabled=${!fb} @click=${() => callBoard(t.id, m.key, fb!, m.a!, m.b!)}>Aufrufen</button>`}
    <button class="pri" @click=${() => play(m)}>Hier zählen</button><button @click=${() => enterResult(t, m)}>Ergebnis</button></div></div>`;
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
  return html`<div class="head"><div><button class="lnk" @click=${() => { U.tv = null; rerender(); }}>← Alle Turniere</button><h2>${t.name}</h2>
      <div class="mut small">${yr(t.date)} · ${FMT[t.cfg.fmt]} · ${t.cfg.start} ${t.cfg.dout ? 'Double Out' : 'Single Out'} · ${t.entrants.length} Teilnehmer · ${t.cfg.boards} Board${t.cfg.boards > 1 ? 's' : ''}</div></div></div>
    ${v.done ? html`<div class="champ card"><span>Turniersieger</span><div class="num">${pname(v.champ)}</div></div>` : nothing}
    ${ready.length ? html`<section class="card ts"><h3>An den Boards</h3>${called.length ? called.map(row) : html`<p class="mut small">Noch kein Spiel aufgerufen. „Aufrufen“ teilt das nächste freie Board zu.</p>`}
      <h3 style="margin-top:16px">Spielbereit (${wait.length})</h3>${wait.length ? wait.map(row) : html`<p class="mut small">Alle bereiten Spiele sind aufgerufen.</p>`}</section>` : nothing}
    ${v.groups ? html`<div class="grps">${v.groups.map((G, gi) => html`<section class="card ts"><h3>${t.cfg.fmt === 'liga' ? 'Tabelle' : 'Gruppe ' + 'ABCD'[gi]} <span class="mut small">· Bo${t.cfg.bo.grp}</span></h3>
      <table class="t"><thead><tr><th>Spieler</th><th class="r">Sp</th><th class="r">Siege</th><th class="r">Legs</th></tr></thead>
      <tbody>${table(v.matches, G, gi).map((r, i) => html`<tr class=${t.cfg.fmt === 'grp' && i < t.cfg.adv ? 'q' : ''}><td>${i + 1}. ${pname(r.p)}</td><td class="r">${r.sp}</td><td class="r">${r.w}</td><td class="r">${r.lf}:${r.la}</td></tr>`)}</tbody></table>
      <details><summary>Alle Spiele</summary>${v.matches.filter(m => m.stage === 'g' && m.g === gi).map(m => html`<div class="gm1"><span>${pname(m.a)} – ${pname(m.b)}</span><b>${m.win ? `${m.la}:${m.lb}` : '–'}</b></div>`)}</details></section>`)}</div>` : nothing}
    ${R ? html`<section class="card ts"><h3>K.-o.-Runde</h3><div class="brk">${Array.from({ length: R }, (_, r) => {
      const ms = ko.filter(m => m.r === r).sort((a, b) => a.i - b.i);
      return html`<div class="rd"><div class="lg">${roundName(ms[0].size!)} · Bo${boForSize(t.cfg, ms[0].size!)}</div><div class="rdm">${ms.map(m => html`<div class="bm ${m.bye ? 'bye' : ''}">
        ${(['a', 'b'] as const).map(s => html`<div class=${m.win && m.win === m[s] ? 'w' : ''}><span>${m.bye && !m[s] ? html`<span class="mut">Freilos</span>` : m[s] ? pname(m[s]) : html`<span class="mut">offen</span>`}</span><b>${m.win && !m.bye ? (s === 'a' ? m.la : m.lb) : ''}</b></div>`)}</div>`)}</div></div>`;
    })}</div></section>` : t.cfg.fmt === 'grp' ? html`<p class="mut small">Die K.-o.-Runde wird automatisch ausgelost, sobald alle Gruppenspiele gespielt sind: Gruppensieger gegen Zweite einer anderen Gruppe.</p>` : nothing}
    <section class="card ts"><h3>Turnierstatistik</h3>
      ${rows.length ? html`<table class="t"><thead><tr><th>Spieler</th><th class="r">3-Dart-Ø</th><th class="r">Highfinish</th><th class="r">180er</th></tr></thead>
        <tbody>${rows.map(([p, a]) => html`<tr><td>${pname(p)}</td><td class="r">${fmt((a.pts / a.darts) * 3)}</td><td class="r">${a.hi || '–'}</td><td class="r">${a.n180}</td></tr>`)}</tbody></table>` : nothing}
      <p class="mut small">Enthält nur Spiele, die in der App gezählt wurden. Sie zählen auch in die persönliche Statistik.</p></section>
    ${canDelete ? html`<p><button class="dang" @click=${async () => { if (await confirm(`${t.name} löschen?`, 'Turnierbaum und Ergebnisse werden entfernt. Gezählte Spiele bleiben in der persönlichen Statistik.', 'Löschen', true)) { deleteTournament(t.id); U.tv = null; rerender(); } }}>Turnier löschen</button></p>` : nothing}`;
}

export function turniereView() {
  if (U.tv === 'new') return newView();
  const t = U.tv && S.tournaments.find(x => x.id === U.tv);
  if (t) return detailView(t);
  return html`<div class="head"><h2>Turniere</h2><button class="pri" @click=${() => { U.nt = null; U.tv = 'new'; rerender(); }}>Neues Turnier</button></div>
    ${S.tournaments.length ? [...S.tournaments].sort((a, b) => (a.date < b.date ? 1 : -1)).map(t => {
      const v = derive(t, new Map(Object.entries(S.results[t.id] ?? {})));
      return html`<button class="card tl" @click=${() => { U.tv = t.id; rerender(); }}><div class="lg">${WD[parseYmd(t.date).getDay()]}, ${yr(t.date)} · ${FMT[t.cfg.fmt]} · ${t.entrants.length} Teilnehmer</div>
        <h3>${t.name}</h3><div class="mut small">${v.done ? 'Sieger: ' + pname(v.champ) : `Läuft · ${v.matches.filter(m => m.win && !m.bye).length} Spiele gespielt`}</div></button>`;
    }) : html`<p class="card">Noch keine Turniere.</p>`}`;
}
