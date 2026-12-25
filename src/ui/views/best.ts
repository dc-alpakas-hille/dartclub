import { html, nothing } from 'lit-html';
import { S, active, extVisits, player, retryVisits, toggleAd, withAd, type AdGame, type AdSide, type ExtVisit, type LigaGame, type LigaRow, type LigaSide } from '../../data/store';
import { WD, dShort, fmt, parseYmd } from '../../lib/util';
import { ligaGamesOf } from '../../domain/liga';
import { markedLeg, type LegMark } from '../../domain/stats';
import { U, rerender } from '../core';

/**
 * „Bestes Einzel / Doppel“ eines Spielers: je Art das stärkste Ligaspiel aus 3K (höchster Ø), aufgebaut
 * wie der Spielbericht, und getrennt davon das beste Leg über alle Spiele (wenigste Darts).
 * Dazu die Doppelpartner und die 3K-Bestleistungen, an denen der Spieler beteiligt war.
 * Mit „Autodarts einbeziehen“ zählen auch die 501-Spiele aus Autodarts als Einzel.
 */

const side = (x: AdSide): LigaSide => ({ ...x, legs: x.legs ?? [] });
const adGame = (a: AdGame): LigaGame => ({
  id: a.id, eventId: 0, teamId: null, date: a.date, kind: 'einzel', players: [a.playerId], names: player(a.playerId)?.name ?? '',
  opponent: a.opponent ?? 'Gegner', label: 'Autodarts', s: side(a.summary), opp: a.opp ? side(a.opp) : null,
});
/** Autodarts-Spiele eines Spielers im Format der Ligaspiele (immer Einzel) */
function adGames(pid: string): LigaGame[] {
  // nur fertig gespielte Spiele: abgebrochene (kein Leg gewonnen, z. B. 0:0) zählen nicht
  return (S.ad ?? []).filter(a => a.playerId === pid && a.summary?.darts && (a.summary.legsW || a.opp?.legsW)).map(adGame);
}

const avgOf = (s: LigaSide) => (s.darts ? (s.pts / s.darts) * 3 : NaN);
const f9Of = (s: LigaSide) => (s.f9d ? (s.f9p / s.f9d) * 3 : NaN);
const lost = (s: LigaSide) => s.legsP - s.legsW;
const won = (g: LigaGame) => g.s.legsW > lost(g.s);
const bestLeg = (s: LigaSide) => s.best || Infinity;
const n = (x: number, d = 2) => (Number.isFinite(x) ? fmt(x, d) : '–');

/** Doppelpartner: der andere Name aus „A & B“ */
function partnerOf(g: LigaGame, pid: string) {
  const other = g.players.find(p => p !== pid);
  if (other) return player(other)?.name ?? g.names;
  const me = (player(pid)?.name ?? '').toLowerCase();
  return g.names.split(' & ').find(x => x.toLowerCase() !== me) ?? g.names;
}

/** Spiele nach Ø, bei Gleichstand das kürzere beste Leg zuerst */
function rank(list: LigaGame[]) {
  return [...list].filter(g => g.s?.darts).sort((a, b) => avgOf(b.s) - avgOf(a.s) || bestLeg(a.s) - bestLeg(b.s));
}

/** Bestes Leg über alle Spiele: wenigste Darts, bei Gleichstand höheres Checkout, dann das neuere */
function topLeg(list: LigaGame[]) {
  let top: { g: LigaGame; i: number | null; d: number; s: number | null; co: number | null } | null = null;
  for (const g of list) {
    const legs = g.s.legs?.length ? g.s.legs.map((l, i) => ({ ...l, i })).filter(l => l.w && l.d)
      : g.s.best ? [{ d: g.s.best, s: null, co: null, i: null }] : [];
    for (const l of legs) {
      const better = !top || l.d < top.d || (l.d === top.d && ((l.co ?? 0) > (top.co ?? 0) || ((l.co ?? 0) === (top.co ?? 0) && g.date > top.g.date)));
      if (better) top = { g, i: l.i, d: l.d, s: l.s ?? null, co: l.co ?? null };
    }
  }
  return top;
}

function legCard(title: string, list: LigaGame[], bestGame: LigaGame | undefined, pid: string) {
  const t = topLeg(list);
  if (!t) return nothing;
  const same = t.g.id === bestGame?.id;
  const open = () => { U.bestLeg = { id: t.g.id, i: t.i, title }; rerender(); scrollTo(0, 0); };
  return html`<section class="card bleg click" role="button" tabindex="0" title="Zum Leg im Spiel" @click=${open} @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }}>
    <div class="bhead"><h3 class="h3">${title}</h3>${same ? html`<span class="chip y">im besten Spiel</span>` : nothing}<span class="mut small" style="margin-left:auto">Zum Leg ›</span></div>
    <div class="blrow"><div class="num">${t.d}<small> Darts</small></div>
      <div class="kpis">
        <div class="card kpi"><span>Ø im Leg</span><div class="num">${t.s ? n((t.s / t.d) * 3) : '–'}</div></div>
        <div class="card kpi"><span>Checkout</span><div class="num">${t.co ?? '–'}</div></div>
      </div></div>
    <div class="mut small">${t.i != null ? `Leg ${t.i + 1} · ` : ''}${WD[parseYmd(t.g.date).getDay()]}, ${dShort(t.g.date)} · gegen ${t.g.opponent}${t.g.kind === 'doppel' ? ` · mit ${partnerOf(t.g, pid)}` : ''}${t.g.label ? ` · ${t.g.label}` : ''}</div>
  </section>`;
}

/** Feld eines Darts lesbar: T20 → T20, S5 → 5, 25 → 25, Bull → Bull */
const dartTxt = (d: string) => (/^S\d+$/.test(d) ? d.slice(1) : d);

/**
 * Scoreboard eines Legs, Aufnahme für Aufnahme: je Seite Punkte (mit den einzelnen Darts) und Rest.
 * Überworfen erkennt es an der Markierung der Quelle oder am Rest (mehr als übrig oder Rest 1).
 */
function legBoard(g: LigaGame, l: number, s: ExtVisit[] | undefined, o: ExtVisit[] | undefined) {
  const cols = [[g.names, s], ...(o?.length ? [[g.opponent, o]] : [])] as [string, ExtVisit[] | undefined][];
  const lg = (x: LigaSide | null | undefined) => x?.legs?.[l];
  const won = [lg(g.s)?.w, lg(g.opp)?.w];
  const rows = cols.map(([, vs]) => {
    let rest = 501;
    return (vs ?? []).map(v => {
      const bust = !!v.b || v.p > rest || rest - v.p === 1;
      const before = rest;
      if (!bust) rest -= v.p;
      return { v, bust, rest, fin: !bust && rest === 0 && before > 0 };
    });
  });
  const n = Math.max(0, ...rows.map(r => r.length));
  let darts = 0;
  return html`<div class="rtw"><table class="t sbd aufn"><thead>
      <tr><th class="dc"></th>${cols.map(([nm], i) => html`<th colspan="2" class=${won[i] ? 'w' : ''}>${nm}${won[i] ? ' ✓' : ''}</th>`)}</tr>
      <tr><th class="dc">Darts</th>${cols.map(() => html`<th class="r">Aufnahme</th><th class="r">Rest</th>`)}</tr></thead>
    <tbody><tr><td class="dc"></td>${cols.map(() => html`<td></td><td class="r">501</td>`)}</tr>
    ${Array.from({ length: n }, (_, r) => {
      darts += rows.map(x => x[r]?.v.n).find(Boolean) ?? 3;   // Zähler nach der eigenen Seite (Checkout mit 1–2 Darts)
      return html`<tr><td class="dc">${darts}</td>${rows.map(x => {
        const c = x[r];
        if (!c) return html`<td></td><td></td>`;
        const cls = c.fin ? 'fin' : c.bust ? 'bust' : '';
        return html`<td class="r ${cls}"><b>${c.bust ? 'Bust' : c.v.p}</b>${c.v.t?.length ? html`<span class="drt">${c.v.t.map(dartTxt).join(' · ')}</span>` : nothing}</td>
          <td class="r ${c.fin ? 'fin' : ''}">${c.rest}</td>`;
      })}</tr>`;
    })}</tbody></table></div>`;
}

/** Aufnahmen eines Spiels mit Leg-Auswahl (vorgewählt: das markierte Leg) */
function visitsSection(g: LigaGame, hi: number | null) {
  const x = extVisits(g.id);
  const legs = g.s.legs?.length ?? 0;
  const head = html`<h4 id="aufnahmen">Aufnahmen</h4>`;
  if (x === undefined) return html`${head}<p class="mut small">Aufnahmen werden geladen …</p>`;
  if (x === 'err') return html`${head}<p class="mut small">Aufnahmen konnten nicht geladen werden. <button class="lnk" @click=${() => { retryVisits(g.id); rerender(); }}>Nochmal versuchen</button></p>`;
  const ad = g.id.startsWith('ad:');
  if (!x.s?.some(l => l.length)) return html`${head}<p class="mut small">${ad && x.pending
    ? 'Die einzelnen Aufnahmen kommen beim nächsten Autodarts-Abgleich dazu (Konto → Autodarts → Jetzt abgleichen).'
    : ad ? 'Autodarts liefert für dieses Spiel keine einzelnen Aufnahmen.'
    : 'Für dieses Ligaspiel hat 3K keine einzelnen Aufnahmen (nicht jeder Verein zählt mit der 3K-Software).'}</p>`;
  const n = Math.max(legs, x.s.length);
  const sel = (U.bestSb ??= {}) as Record<string, number>;
  const key = `${g.id}|${hi}`;   // Auswahl je Ansicht: beim erneuten Öffnen über „Bestes Leg“ wieder das markierte Leg
  const l = Math.min(sel[key] ?? hi ?? Math.max(0, g.s.legs?.findIndex(y => y.w) ?? 0), n - 1);
  return html`${head}
    ${n > 1 ? html`<div class="seg legsel">${Array.from({ length: n }, (_, i) => html`<button class=${l === i ? 'on' : ''} @click=${() => { sel[key] = i; rerender(); }}>Leg ${i + 1}${i === hi ? ' ★' : ''}</button>`)}</div>` : nothing}
    ${legBoard(g, l, x.s[l], x.o?.[l])}
    <p class="mut small">Grün = Leg beendet, rot durchgestrichen = überworfen.${hi != null ? ' ★ = markiertes Leg.' : ''}</p>`;
}

/** Spielbericht eines 3K-Spiels, im Stil von x01Report (beide Seiten, soweit 3K sie liefert) */
function gameCard(title: string, g: LigaGame | undefined, pid: string, empty: string, hi: number | null = null, visits = true) {
  if (!g) return html`<section class="card report best"><h3 class="h3">${title}</h3><p class="mut">${empty}</p></section>`;
  const sides: [string, LigaSide][] = [[g.names, g.s], ...(g.opp ? [[g.opponent, g.opp] as [string, LigaSide]] : [])];
  const legs = Math.max(...sides.map(([, s]) => s.legs?.length ?? 0));
  const legHead = Array.from({ length: legs }, (_, i) => String(i + 1));
  // hi: Spalte des gezeigten Legs (nur in den Leg-Tabellen, erkennbar an den Spaltenköpfen 1, 2, 3 …)
  const hc = (i: number, isLeg: boolean) => (isLeg && hi === i ? 'r hl' : 'r');
  let legTbl = false;
  const row = (label: string, cells: unknown[]) => html`<tr><td>${label}</td>${cells.map((x, i) => html`<td class=${hc(i, legTbl)}>${x}</td>`)}</tr>`;
  const tbl = (t: string, head: string[], rows: () => unknown, isLeg = false) => { legTbl = isLeg; const r = rows(); legTbl = false;
    return html`<h4>${t}</h4><div class="rtw"><table class="t rt"><thead><tr><th></th>${head.map((h, i) => html`<th class=${hc(i, isLeg)}>${h}</th>`)}</tr></thead><tbody>${r}</tbody></table></div>`; };
  const leg = (s: LigaSide, i: number) => s.legs?.[i];
  const res = g.opp ? `${g.s.legsW} : ${g.opp.legsW}` : `${g.s.legsW} : ${lost(g.s)}`;
  return html`<section class="card report best">
    <div class="bhead"><h3 class="h3">${title}</h3><span class="chip ${won(g) ? 'y' : 'o'}">${won(g) ? 'Gewonnen' : 'Verloren'}</span></div>
    <div class="bres"><div><b>${g.names}</b><span class="mut">${g.opponent}</span></div><div class="num">${res}</div></div>
    <div class="mut small">${WD[parseYmd(g.date).getDay()]}, ${dShort(g.date)}${g.label ? ` · ${g.label}` : ''}${g.kind === 'doppel' ? ` · mit ${partnerOf(g, pid)}` : ''}</div>
    <div class="kpis">
      <div class="card kpi"><span>3-Dart-Ø</span><div class="num">${n(avgOf(g.s))}</div></div>
      <div class="card kpi"><span>First 9</span><div class="num">${n(f9Of(g.s))}</div></div>
      <div class="card kpi"><span>180er</span><div class="num">${g.s.n180}</div></div>
      <div class="card kpi"><span>Höchstes Finish</span><div class="num">${g.s.hi || '–'}</div></div>
    </div>
    ${tbl('Scoring', ['60+', '80+', '100+', '140+', '180'], () => sides.map(([nm, s]) => row(nm, [s.n60 ?? '–', s.n80 ?? '–', s.n100, s.n140, s.n180])))}
    ${tbl('Averages', ['Ø', 'First 9'], () => sides.map(([nm, s]) => row(nm, [n(avgOf(s)), n(f9Of(s))])))}
    ${legs ? html`
      <div id="legs"></div>
      ${tbl('Darts je Leg', legHead, () => sides.map(([nm, s]) => row(nm, legHead.map((_, i) => { const l = leg(s, i); return !l ? '–' : l.w ? html`<b>${l.d}</b>` : html`<span class="mut">(${l.d})</span>`; }))), true)}
      ${tbl('Ø je Leg', legHead, () => sides.map(([nm, s]) => row(nm, legHead.map((_, i) => { const l = leg(s, i); return l?.d && l.s ? n((l.s / l.d) * 3) : '–'; }))), true)}
      ${tbl('Checkouts je Leg', legHead, () => sides.map(([nm, s]) => row(nm, legHead.map((_, i) => leg(s, i)?.co ?? '–'))), true)}
      <p class="mut small">Darts in Klammern = Leg verloren.</p>` : nothing}
    ${visits ? visitsSection(g, hi) : nothing}
  </section>`;
}

/** Weitere starke Spiele unter der Karte */
function moreList(list: LigaGame[], pid: string) {
  if (list.length < 2) return nothing;
  return html`<div class="bmore">${list.slice(1, 6).map((g, i) => html`<div class="gm1"><span>${i + 2}. ${dShort(g.date)} · ${g.kind === 'doppel' ? `mit ${partnerOf(g, pid)} · ` : ''}gegen ${g.opponent}</span>
    <b>Ø ${n(avgOf(g.s))}</b></div>`)}</div>`;
}

/** Doppelpartner aus den einzelnen Spielen, sonst aus der Ligastatistik (Paarungen „A & B“) */
function partners(pid: string, dbl: LigaGame[]) {
  const me = (player(pid)?.name ?? '').toLowerCase();
  type P = { name: string; g: number; w: number; pts: number; darts: number; best: number; src: string };
  const by = new Map<string, P>();
  if (dbl.length) {
    for (const g of dbl) {
      const k = partnerOf(g, pid), p = by.get(k) ?? { name: k, g: 0, w: 0, pts: 0, darts: 0, best: Infinity, src: '' };
      p.g++; p.w += won(g) ? 1 : 0; p.pts += g.s.pts; p.darts += g.s.darts; p.best = Math.min(p.best, bestLeg(g.s));
      by.set(k, p);
    }
  } else {
    for (const [ev, snap] of Object.entries(S.snapshots)) {
      const st = snap.statistics; if (!st) continue;
      const ix = (c: string) => st.cols.indexOf(c);
      const league = S.teams.find(t => t.threek_event === Number(ev))?.league ?? S.seasons.find(s => s.event_id === Number(ev))?.label ?? '';
      for (const r of st.rows) {
        const names = String(r[ix('n')]).split(' & ').map(x => x.trim());
        if (names.length < 2 || !names.some(x => x.toLowerCase() === me)) continue;
        const k = names.find(x => x.toLowerCase() !== me) ?? names[1];
        const p = by.get(k) ?? { name: k, g: 0, w: 0, pts: 0, darts: 0, best: Infinity, src: '' };
        p.g += Number(r[ix('g')]) || 0; p.w += Number(r[ix('w')]) || 0; p.pts += Number(r[ix('s')]) || 0; p.darts += Number(r[ix('k')]) || 0;
        p.src = [p.src, league].filter(Boolean).join(', ');
        by.set(k, p);
      }
    }
  }
  const rows = [...by.values()].sort((a, b) => (b.darts ? b.pts / b.darts : 0) - (a.darts ? a.pts / a.darts : 0));
  if (!rows.length) return nothing;
  return html`<section class="card ts"><h3>Doppelpartner</h3>
    <table class="t stack"><thead><tr><th>Partner</th><th class="r">Doppel</th><th class="r">Siege</th><th class="r">3-Dart-Ø</th>${dbl.length ? html`<th class="r">Bestes Leg</th>` : nothing}</tr></thead>
    <tbody>${rows.map(p => html`<tr><td data-l="Partner">${p.name}${p.src ? html`<span class="mut small"> · ${p.src}</span>` : nothing}</td><td class="r" data-l="Doppel">${p.g}</td><td class="r" data-l="Siege">${p.w}</td>
      <td class="r" data-l="3-Dart-Ø">${p.darts ? fmt((p.pts / p.darts) * 3) : '–'}</td>${dbl.length ? html`<td class="r" data-l="Bestes Leg">${Number.isFinite(p.best) ? p.best + ' Darts' : '–'}</td>` : nothing}</tr>`)}</tbody></table>
    ${dbl.length ? nothing : html`<p class="mut small">Aus der Ligastatistik von 3K (Saisonwerte je Paarung).</p>`}</section>`;
}

/** 3K-Bestleistungen (180er, Highfinish, Shortgame …), an denen der Spieler beteiligt war */
function records(pid: string) {
  const me = (player(pid)?.name ?? '').toLowerCase();
  const out: { cat: string; who: string; v: string; league: string; short: boolean; val: number }[] = [];
  for (const [ev, snap] of Object.entries(S.snapshots)) {
    const league = S.teams.find(t => t.threek_event === Number(ev))?.league ?? S.seasons.find(s => s.event_id === Number(ev))?.label ?? '';
    for (const c of snap.performance ?? []) for (const e of c.e) {
      if (!String(e[0]).toLowerCase().split(' & ').map(x => x.trim()).includes(me)) continue;
      const short = c.t === 'SG' || c.t === 'SGD';
      out.push({ cat: c.n, who: e[0], v: c.t === 'HS' && c.min === c.max ? `${e[2]}×` : `${e[1]}${short ? ' Darts' : ''}${e[2] > 1 ? ` (${e[2]}×)` : ''}`, league, short, val: e[1] });
    }
  }
  if (!out.length) return nothing;
  out.sort((a, b) => a.cat.localeCompare(b.cat, 'de') || (a.short ? a.val - b.val : b.val - a.val));
  return html`<section class="card ts"><h3>Bestleistungen bei 3K</h3>
    ${out.map(r => html`<div class="gm1"><span>${r.cat}<span class="mut small"> · ${r.who}${r.league ? ` · ${r.league}` : ''}</span></span><b>${r.v}</b></div>`)}</section>`;
}

const adLink = (g: LigaGame) => (g.id.startsWith('ad:')
  ? html`<p><a class="btn" href=${`https://play.autodarts.com/history/matches/${g.id.slice(3)}`} target="_blank" rel="noopener">In Autodarts öffnen</a></p>` : nothing);

/** Autodarts-Spiel oder Ligaspieltag aus der Statistik, auf Wunsch mit markiertem Leg; null, wenn der Eintrag nicht mehr da ist */
export function extGamePage(id: string, back: () => void, mark?: LegMark | null) {
  const page = (title: string, sub: string, body: unknown) => html`<div class="head"><div><button class="lnk" @click=${back}>← Zurück zur Statistik</button>
    <h2>${title}</h2><div class="mut small">${sub}</div></div></div>${body}`;
  const a = S.ad?.find(x => x.id === id);
  if (a) { const g = adGame(a); return page(`${g.names} gegen ${g.opponent}`, `Autodarts · ${dShort(g.date)}`, html`${gameCard('Einzel', g, a.playerId, '', markedLeg(g.s.legs, mark))}${adLink(g)}`); }
  const l = S.liga.find(x => x.id === id);
  if (!l) return null;
  const games = ligaGamesOf(l, S.ligaGames ?? []), name = player(l.playerId)?.name ?? '?';
  const sub = `Liga · ${dShort(l.date)}${l.label ? ` · ${l.label}` : ''}`;
  if (games.length) return page(games.length === 1 ? `${name} gegen ${games[0].opponent}` : `${name}: ${games.length} Einzel`, sub,
    html`<div class="bgrid">${games.map((g, i) => html`<div>${gameCard(games.length > 1 ? `${i + 1}. Einzel` : 'Einzel', g, l.playerId, '', markedLeg(g.s.legs, mark))}</div>`)}</div>`);
  return page(name, sub, ligaSum(l));
}
/** Ligaspieltag ohne einzelne Spiele von 3K: nur die Summen des Spielers */
function ligaSum(l: LigaRow) {
  const s = l.summary as LigaSide;
  const k = (label: string, v: unknown) => html`<div class="card kpi"><span>${label}</span><div class="num">${v}</div></div>`;
  return html`<div class="kpis">${k('3-Dart-Ø', n(avgOf(s)))}${k('First 9', n(f9Of(s)))}${k('Legs', `${s.legsW} : ${lost(s)}`)}${k('100+ / 140+ / 180', `${s.n100} / ${s.n140} / ${s.n180}`)}${k('Höchstes Finish', s.hi || '–')}${k('Bestes Leg', s.best ? `${s.best} Darts` : '–')}</div>
    <p class="mut small">Für diesen Spieltag liegen nur die zusammengefassten Einzel vor.</p>`;
}

/** Ein einzelnes Spiel mit hervorgehobenem Leg (aus „Bestes Leg“ geöffnet) */
function legPage(g: LigaGame, i: number | null, title: string, pid: string, game = false) {
  const back = () => { U.bestLeg = null; rerender(); scrollTo(0, 0); };
  // markierte Spalte in den Leg-Tabellen sichtbar machen, ohne die Seite zu verschieben (oben steht das Leg im Detail)
  requestAnimationFrame(() => document.querySelectorAll<HTMLElement>('.best .rtw').forEach(w => { const c = w.querySelector<HTMLElement>('.hl'); if (c) w.scrollLeft = c.offsetLeft - w.clientWidth / 2 + c.offsetWidth / 2; }));
  return html`<div class="head"><div><button class="lnk" @click=${back}>← Zurück zu ${U.bestOvOn ? 'Bestenliste' : 'Bestes Einzel & Doppel'}</button>
      <h2>${title}</h2><div class="mut small">${game ? `Ø ${n(avgOf(g.s))}` : i != null ? `Leg ${i + 1} ist markiert.` : 'Werte je Leg liegen für dieses Spiel nicht vor.'}</div></div></div>
    ${i != null ? html`<section class="card report best"><div class="bhead"><h3 class="h3">Leg im Detail</h3>${g.s.legs?.[i] ? html`<span class="chip y">Leg ${i + 1} · ${g.s.legs[i].d} Darts</span>` : nothing}</div>
      <div class="mut small">${WD[parseYmd(g.date).getDay()]}, ${dShort(g.date)} · ${g.names} gegen ${g.opponent}${g.label ? ` · ${g.label}` : ''}</div>
      ${visitsSection(g, i)}</section>` : nothing}
    ${gameCard(g.kind === 'doppel' ? 'Doppel' : 'Einzel', g, pid, '', i, i == null)}
    ${adLink(g)}`;
}

/** Spiele eines Spielers für die Auswertung (3K, auf Wunsch mit Autodarts) */
function gamesOf(pid: string, club = false) {
  const hasAd = !(club && player(pid)?.hideAd) && (S.ad ?? []).some(a => a.playerId === pid);
  return [...(S.ligaGames ?? []).filter(g => g.players.includes(pid)), ...(hasAd && withAd() ? adGames(pid) : [])];
}

type OvSort = 'leg' | 'game' | 'name' | 'n';
const ov = () => (U.bestOv ??= { kind: 'einzel' as 'einzel' | 'doppel', sort: 'leg' as OvSort, dir: 1 });

/** Bestenliste: alle Spieler mit bestem Leg und bestem Spiel, sortierbar */
function overview() {
  const q = ov();
  const rows = active().filter(p => p.kind !== 'gast').map(p => {
    const list = rank(gamesOf(p.id, true).filter(g => g.kind === q.kind));
    return { p, n: list.length, game: list[0] as LigaGame | undefined, leg: topLeg(list) };
  }).filter(r => r.n);
  const val = (r: typeof rows[number]) => q.sort === 'leg' ? (r.leg?.d ?? Infinity) : q.sort === 'game' ? -(r.game ? avgOf(r.game.s) : -Infinity) : q.sort === 'n' ? -r.n : 0;
  rows.sort((a, b) => q.sort === 'name' ? q.dir * a.p.name.localeCompare(b.p.name, 'de')
    : (val(a) - val(b)) * q.dir
      || (q.sort === 'leg' ? (b.game ? avgOf(b.game.s) : 0) - (a.game ? avgOf(a.game.s) : 0) : (a.leg?.d ?? 99) - (b.leg?.d ?? 99))
      || a.p.name.localeCompare(b.p.name, 'de'));
  const th = (k: OvSort, l: string, left = false) => html`<th class=${left ? '' : 'r'}><button class="th" @click=${() => { if (q.sort === k) q.dir = -q.dir; else { q.sort = k; q.dir = 1; } rerender(); }}>${l}${q.sort === k ? (q.dir > 0 ? ' ▾' : ' ▴') : ''}</button></th>`;
  const openLeg = (r: typeof rows[number]) => { if (!r.leg) return; U.best = r.p.id; U.bestLeg = { id: r.leg.g.id, i: r.leg.i, title: `Bestes Leg im ${q.kind === 'doppel' ? 'Doppel' : 'Einzel'} · ${r.p.name}` }; rerender(); scrollTo(0, 0); };
  const openGame = (r: typeof rows[number]) => { if (!r.game) return; U.best = r.p.id; U.bestLeg = { id: r.game.id, i: null, game: true, title: `Bestes ${q.kind === 'doppel' ? 'Doppel' : 'Einzel'} · ${r.p.name}` }; rerender(); scrollTo(0, 0); };
  const who = (g: LigaGame, p: string) => `${dShort(g.date)} · ${g.kind === 'doppel' ? `mit ${partnerOf(g, p)} · ` : ''}gegen ${g.opponent}`;
  return html`<div class="ctl"><div class="seg">${([['einzel', 'Einzel'], ['doppel', 'Doppel']] as const).map(([k, l]) =>
      html`<button class=${q.kind === k ? 'on' : ''} @click=${() => { q.kind = k; rerender(); }}>${l}</button>`)}</div>
      ${(S.ad ?? []).length ? html`<button class="tog ${withAd() ? 'on' : ''}" role="switch" aria-checked=${withAd()} @click=${() => { toggleAd(); rerender(); }}><i></i>Autodarts einbeziehen</button>` : nothing}</div>
    ${rows.length ? html`<div class="card lgwrap"><table class="t lgt bov"><thead><tr><th class="r">#</th>${th('name', 'Spieler', true)}${th('leg', 'Bestes Leg')}${th('game', 'Bestes Spiel (Ø)')}${th('n', q.kind === 'doppel' ? 'Doppel' : 'Einzel')}</tr></thead>
      <tbody>${rows.map((r, i) => html`<tr class=${r.p.id === S.who?.player ? 'ours' : ''}><td class="r">${i + 1}</td>
        <td><button class="lnk" title="Alle Werte des Spielers" @click=${() => { U.best = r.p.id; U.bestOvOn = false; U.bestFromOv = true; rerender(); scrollTo(0, 0); }}>${r.p.name}</button></td>
        <td class="r">${r.leg ? html`<button class="lnk" title="Zum Leg im Spiel" @click=${() => openLeg(r)}><b>${r.leg.d} Darts</b></button><span class="mut small sub">${who(r.leg.g, r.p.id)}${r.leg.g.id === r.game?.id ? ' · im besten Spiel' : ''}</span>` : '–'}</td>
        <td class="r">${r.game ? html`<button class="lnk" title="Zum Spiel" @click=${() => openGame(r)}><b>${n(avgOf(r.game.s))}</b></button><span class="mut small sub">${who(r.game, r.p.id)} · ${r.game.s.legsW}:${r.game.opp ? r.game.opp.legsW : lost(r.game.s)}</span>` : '–'}</td>
        <td class="r">${r.n}</td></tr>`)}</tbody></table></div>
      <p class="mut small">Bestes Leg = wenigste Darts in einem gewonnenen Leg, bestes Spiel = höchster 3-Dart-Ø, jeweils getrennt ermittelt. Spaltenkopf antippen zum Sortieren, Werte antippen zum Spiel.${q.kind === 'doppel' ? ' Im Doppel zählt das Leg der Paarung für beide Spieler.' : ''}${withAd() && active().some(p => p.hideAd) ? ' Ausgeblendete Autodarts-Spiele zählen hier nicht mit.' : ''}</p>`
      : html`<p class="card">Noch keine ${q.kind === 'doppel' ? 'Doppel' : 'Einzel'} übernommen.</p>`}`;
}

export function bestPage(pid: string) {
  const p = player(pid);
  const hasAd = (S.ad ?? []).some(a => a.playerId === pid);
  const mine = gamesOf(pid);
  const ez = rank(mine.filter(g => g.kind === 'einzel')), dbl = rank(mine.filter(g => g.kind === 'doppel'));
  const none = !(S.ligaGames ?? []).length && !mine.length;
  const bl = U.bestLeg as { id: string; i: number | null; title: string; game?: boolean } | null;
  const lg = bl && mine.find(g => g.id === bl.id);
  if (bl && lg) return legPage(lg, bl.i, bl.title, pid, !!bl.game);
  if (bl) U.bestLeg = null;
  // aus der Bestenliste gekommen: zurück dorthin, sonst zur Statistik
  const back = !U.bestOvOn && U.bestFromOv
    ? html`<button class="lnk" @click=${() => { U.bestOvOn = true; U.bestFromOv = false; rerender(); scrollTo(0, 0); }}>← Zurück zur Bestenliste</button>`
    : html`<button class="lnk" @click=${() => { U.best = null; U.bestLeg = null; U.bestFromOv = false; rerender(); }}>← Zurück zur Statistik</button>`;
  const mode = html`<div class="seg">${([[false, p?.name ?? 'Spieler'], [true, 'Alle Spieler']] as [boolean, string][]).map(([k, l]) =>
    html`<button class=${!!U.bestOvOn === k ? 'on' : ''} @click=${() => { U.bestOvOn = k; U.bestFromOv = false; rerender(); }}>${l}</button>`)}</div>`;
  if (U.bestOvOn) return html`<div class="head"><div>${back}<h2>Bestenliste</h2><div class="mut small">Alle Spieler · bestes Leg und bestes Spiel aus der Liga (3K)${withAd() && (S.ad ?? []).length ? ' und Autodarts' : ''}</div></div>${mode}</div>
    ${overview()}`;
  return html`<div class="head"><div>${back}
      <h2>Bestes Einzel &amp; Doppel</h2><div class="mut small">${p?.name ?? '?'} · Ligaspiele aus 3K${hasAd && withAd() ? ' und Einzel aus Autodarts (501 gegen echte Gegner)' : ''} · bestes Spiel = höchster Ø, bestes Leg = wenigste Darts über alle Spiele</div></div>${mode}</div>
    ${hasAd ? html`<div class="ctl"><button class="tog ${withAd() ? 'on' : ''}" role="switch" aria-checked=${withAd()} @click=${() => { toggleAd(); rerender(); }}><i></i>Autodarts einbeziehen</button></div>` : nothing}
    ${none ? html`<p class="sync small mut">Die einzelnen Einzel und Doppel kommen beim nächsten 3K-Abgleich dazu (auch alle bisherigen Spieltage der laufenden Saison). Bis dahin siehst du hier die Doppelpartner und Bestleistungen aus der Ligastatistik.</p>` : nothing}
    <div class="bgrid">
      <div>${legCard('Bestes Leg im Einzel', ez, ez[0], pid)}${gameCard('Bestes Einzel', ez[0], pid, none ? 'Noch keine Einzel übernommen.' : 'Keine Einzel in der Liga.')}${moreList(ez, pid)}</div>
      <div>${legCard('Bestes Leg im Doppel', dbl, dbl[0], pid)}${gameCard('Bestes Doppel', dbl[0], pid, none ? 'Noch keine Doppel übernommen.' : 'Keine Doppel in der Liga.')}${moreList(dbl, pid)}</div>
    </div>
    ${partners(pid, mine.filter(g => g.kind === 'doppel'))}
    ${records(pid)}`;
}
