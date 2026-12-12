import { html, nothing } from 'lit-html';
import { S, player, type LigaGame, type LigaSide } from '../../data/store';
import { WD, dShort, fmt, parseYmd } from '../../lib/util';
import { U, rerender } from '../core';

/**
 * „Bestes Einzel / Doppel“ eines Spielers: das stärkste Ligaspiel aus 3K je Art, aufgebaut wie der
 * Spielbericht (Scoring, Averages, Darts/Ø/Checkouts je Leg), dazu die Doppelpartner und die
 * 3K-Bestleistungen, an denen der Spieler beteiligt war.
 */
type By = 'avg' | 'leg';
const bq = () => (U.bestQ ??= { by: 'avg' as By });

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

function rank(list: LigaGame[], by: By) {
  return [...list].filter(g => g.s?.darts).sort((a, b) => by === 'leg'
    ? bestLeg(a.s) - bestLeg(b.s) || avgOf(b.s) - avgOf(a.s)
    : avgOf(b.s) - avgOf(a.s) || bestLeg(a.s) - bestLeg(b.s));
}

/** Spielbericht eines 3K-Spiels, im Stil von x01Report (beide Seiten, soweit 3K sie liefert) */
function gameCard(title: string, g: LigaGame | undefined, pid: string, empty: string) {
  if (!g) return html`<section class="card report best"><h3 class="h3">${title}</h3><p class="mut">${empty}</p></section>`;
  const sides: [string, LigaSide][] = [[g.names, g.s], ...(g.opp ? [[g.opponent, g.opp] as [string, LigaSide]] : [])];
  const legs = Math.max(...sides.map(([, s]) => s.legs?.length ?? 0));
  const legHead = Array.from({ length: legs }, (_, i) => String(i + 1));
  const row = (label: string, cells: unknown[]) => html`<tr><td>${label}</td>${cells.map(x => html`<td class="r">${x}</td>`)}</tr>`;
  const tbl = (t: string, head: string[], rows: unknown) => html`<h4>${t}</h4><div class="rtw"><table class="t rt"><thead><tr><th></th>${head.map(h => html`<th class="r">${h}</th>`)}</tr></thead><tbody>${rows}</tbody></table></div>`;
  const leg = (s: LigaSide, i: number) => s.legs?.[i];
  const res = g.opp ? `${g.s.legsW} : ${g.opp.legsW}` : `${g.s.legsW} : ${lost(g.s)}`;
  return html`<section class="card report best">
    <div class="bhead"><h3 class="h3">${title}</h3><span class="chip ${won(g) ? 'y' : 'o'}">${won(g) ? 'Gewonnen' : 'Verloren'}</span></div>
    <div class="bres"><div><b>${g.names}</b><span class="mut">${g.opponent}</span></div><div class="num">${res}</div></div>
    <div class="mut small">${WD[parseYmd(g.date).getDay()]}, ${dShort(g.date)}${g.label ? ` · ${g.label}` : ''}${g.kind === 'doppel' ? ` · mit ${partnerOf(g, pid)}` : ''}</div>
    <div class="kpis">
      <div class="card kpi"><span>3-Dart-Ø</span><div class="num">${n(avgOf(g.s))}</div></div>
      <div class="card kpi"><span>First 9</span><div class="num">${n(f9Of(g.s))}</div></div>
      <div class="card kpi"><span>Bestes Leg</span><div class="num">${g.s.best ? `${g.s.best} Darts` : '–'}</div></div>
      <div class="card kpi"><span>Höchstes Finish</span><div class="num">${g.s.hi || '–'}</div></div>
    </div>
    ${tbl('Scoring', ['100+', '140+', '180'], sides.map(([nm, s]) => row(nm, [s.n100, s.n140, s.n180])))}
    ${tbl('Averages', ['Ø', 'First 9'], sides.map(([nm, s]) => row(nm, [n(avgOf(s)), n(f9Of(s))])))}
    ${legs ? html`
      ${tbl('Darts je Leg', legHead, sides.map(([nm, s]) => row(nm, legHead.map((_, i) => { const l = leg(s, i); return !l ? '–' : l.w ? html`<b>${l.d}</b>` : html`<span class="mut">(${l.d})</span>`; }))))}
      ${tbl('Ø je Leg', legHead, sides.map(([nm, s]) => row(nm, legHead.map((_, i) => { const l = leg(s, i); return l?.d ? n((l.s / l.d) * 3) : '–'; }))))}
      ${tbl('Checkouts je Leg', legHead, sides.map(([nm, s]) => row(nm, legHead.map((_, i) => leg(s, i)?.co ?? '–'))))}
      <p class="mut small">Darts in Klammern = Leg verloren.</p>` : nothing}
  </section>`;
}

/** Weitere starke Spiele unter der Karte */
function moreList(list: LigaGame[], pid: string, by: By) {
  if (list.length < 2) return nothing;
  return html`<div class="bmore">${list.slice(1, 6).map((g, i) => html`<div class="gm1"><span>${i + 2}. ${dShort(g.date)} · ${g.kind === 'doppel' ? `mit ${partnerOf(g, pid)} · ` : ''}gegen ${g.opponent}</span>
    <b>${by === 'leg' && g.s.best ? `${g.s.best} Darts · ` : ''}Ø ${n(avgOf(g.s))}</b></div>`)}</div>`;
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

export function bestPage(pid: string) {
  const q = bq(), p = player(pid);
  const mine = (S.ligaGames ?? []).filter(g => g.players.includes(pid));
  const ez = rank(mine.filter(g => g.kind === 'einzel'), q.by), dbl = rank(mine.filter(g => g.kind === 'doppel'), q.by);
  const seg = html`<div class="seg">${([['avg', 'Höchster Ø'], ['leg', 'Kürzestes Leg']] as [By, string][]).map(([k, l]) =>
    html`<button class=${q.by === k ? 'on' : ''} @click=${() => { q.by = k; rerender(); }}>${l}</button>`)}</div>`;
  const none = !(S.ligaGames ?? []).length;
  return html`<div class="head"><div><button class="lnk" @click=${() => { U.best = null; rerender(); }}>← Zurück zur Statistik</button>
      <h2>Bestes Einzel &amp; Doppel</h2><div class="mut small">${p?.name ?? '?'} · Ligaspiele aus 3K</div></div>${seg}</div>
    ${none ? html`<p class="sync small mut">Die einzelnen Einzel und Doppel kommen beim nächsten 3K-Abgleich dazu (auch alle bisherigen Spieltage der laufenden Saison). Bis dahin siehst du hier die Doppelpartner und Bestleistungen aus der Ligastatistik.</p>` : nothing}
    <div class="bgrid">
      <div>${gameCard('Bestes Einzel', ez[0], pid, none ? 'Noch keine Einzel übernommen.' : 'Keine Einzel in der Liga.')}${moreList(ez, pid, q.by)}</div>
      <div>${gameCard('Bestes Doppel', dbl[0], pid, none ? 'Noch keine Doppel übernommen.' : 'Keine Doppel in der Liga.')}${moreList(dbl, pid, q.by)}</div>
    </div>
    ${partners(pid, mine.filter(g => g.kind === 'doppel'))}
    ${records(pid)}`;
}
