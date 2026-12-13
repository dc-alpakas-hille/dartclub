import { html, nothing } from 'lit-html';
import { S, isAdmin, syncBusy, syncLiga, type Fixture, type LigaGame, type Snapshot, type Team } from '../../data/store';
import { fmt } from '../../lib/util';
import { U, rerender, toast } from '../core';

interface Row {
  n: string; t: string; g: number; w: number; d: number; lw: number; ll: number; k: number; s: number; k9: number; s9: number;
  c80: number; c100: number; c140: number; c180: number; hf: number; dbl: boolean;
  avg: number; adj: number; f9: number; wp: number; lp: number; ours: boolean;
}
type Col = { k: keyof Row; l: string; dec?: number; per?: boolean; left?: boolean };

const COLS: Col[] = [
  { k: 'n', l: 'Spieler', left: true }, { k: 't', l: 'Mannschaft', left: true }, { k: 'g', l: 'Spiele' }, { k: 'wp', l: 'Sieg-%', dec: 0 },
  { k: 'lp', l: 'Leg-%', dec: 0 }, { k: 'avg', l: 'Ø', dec: 2 }, { k: 'adj', l: 'Ø ber.', dec: 2 }, { k: 'f9', l: 'First 9', dec: 2 },
  { k: 'c180', l: '180', per: true }, { k: 'c140', l: '140+', per: true }, { k: 'c100', l: '100+', per: true }, { k: 'c80', l: '80+', per: true }, { k: 'hf', l: 'Max. Finish' },
];

const L = () => (U.lg ??= { view: 'days' as 'days' | 'players', open: null as string | null, ev: null as number | null, team: 'ours', typ: 's', minG: 3, per: false, sort: 'adj' as keyof Row, dir: -1, q: '' });

function rowsOf(snap: Snapshot, ourTeam: string): Row[] {
  const st = snap.statistics;
  if (!st) return [];
  const raw = st.rows.map(r => Object.fromEntries(st.cols.map((c, i) => [c, r[i]]))) as any[];
  return raw.map(r => {
    const avg = r.k ? (r.s / r.k) * 3 : NaN;
    return {
      c80: r.c80 ?? NaN, ...r, dbl: String(r.n).includes(' & '), avg, adj: avg, f9: r.k9 ? (r.s9 / r.k9) * 3 : NaN,
      wp: r.g ? (r.w / r.g) * 100 : NaN, lp: r.lw + r.ll ? (r.lw / (r.lw + r.ll)) * 100 : NaN,
      ours: String(r.t).trim().toLowerCase() === ourTeam.trim().toLowerCase(),
    } as Row;
  });
}

/** Bereinigter Schnitt: wenige Spiele werden zum Liga-Schnitt gezogen (3 Spiele Gewicht) */
function adjust(rows: Row[], k = 3) {
  const s = rows.reduce((a, r) => a + r.s, 0), d = rows.reduce((a, r) => a + r.k, 0), mu = d ? (s / d) * 3 : 0;
  for (const r of rows) r.adj = Number.isFinite(r.avg) ? (r.avg * r.g + mu * k) / (r.g + k) : NaN;
  return mu;
}

type Day = Fixture & { key: string; games: LigaGame[]; calc: boolean };
const won = (g: LigaGame) => g.s.legsW * 2 > g.s.legsP;

/** Spieltage einer Liga: aus dem 3K-Abgleich, sonst aus Terminen und gespeicherten Einzeln/Doppeln zusammengesetzt */
function daysOf(ev: number, snap: Snapshot, teamId: string | null): Day[] {
  const games = (S.ligaGames ?? []).filter(g => g.eventId === ev);
  const keyOf = (g: LigaGame) => (g.matchId != null ? `m${g.matchId}` : `${g.date}|${g.label ?? ''}`);
  const byKey = new Map<string, LigaGame[]>();
  for (const g of games) byKey.set(keyOf(g), [...(byKey.get(keyOf(g)) ?? []), g]);
  let days: Day[];
  if (snap.fixtures?.length) {
    days = snap.fixtures.map(f => ({ ...f, key: `m${f.id}`, games: byKey.get(`m${f.id}`) ?? [], calc: false }));
  } else {
    days = [...byKey.entries()].map(([key, gs], i) => {
      const lb = gs[0].label ?? '', [r, rest = ''] = lb.split(' · '), home = !rest.startsWith('bei ');
      return { id: -i - 1, nr: null, r: rest ? r : null, d: gs[0].date, done: true, home, opp: rest.replace(/^(gegen|bei) /, '') || gs[0].opponent, res: null, key, games: gs, calc: false };
    });
    const now = Date.now() - 864e5;
    for (const m of S.matches) if (teamId && m.teamId === teamId && m.competition === 'Liga' && Date.parse(m.startsAt) >= now)
      days.push({ id: -1000 - days.length, nr: null, r: null, d: m.startsAt, done: false, home: m.home, opp: m.opponent, res: null, key: m.id, games: [], calc: false });
    days.sort((a, b) => String(a.d ?? '').localeCompare(String(b.d ?? '')));
  }
  for (const d of days) if (d.done && !d.res && d.games.length) {
    const w = d.games.filter(won).length;
    d.res = [w, d.games.length - w]; d.calc = true;
  }
  return days;
}

function daysView(ev: number, snap: Snapshot, teamId: string | null, ourTeam: string) {
  const q = L(), days = daysOf(ev, snap, teamId);
  if (!days.length) return html`<p class="card">Für diese Liga sind noch keine Spieltage bekannt. ${isAdmin() ? 'Mit „Jetzt abgleichen“ holst du sie von 3K.' : 'Sie werden beim nächsten Abgleich geholt.'}</p>`;
  const played = days.filter(d => d.done), next = days.find(d => !d.done);
  const tally = played.reduce((a, d) => (d.res ? (d.res[0] > d.res[1] ? a.w++ : d.res[0] < d.res[1] ? a.l++ : a.u++, a) : a), { w: 0, u: 0, l: 0 });
  const date = (s: string | null | undefined, time = false) => {
    if (!s) return 'Termin offen';
    const d = new Date(s);
    const t = d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: '2-digit' });
    return time && (d.getHours() || d.getMinutes()) ? `${t}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr` : t;
  };
  const res = (d: Day) => !d.res ? html`<span class="mut">${d.done ? 'gespielt' : ''}</span>`
    : html`<b class=${(d.res[0] > d.res[1] ? 'fxw' : d.res[0] < d.res[1] ? 'fxl' : 'fxd') + (d.calc ? ' fxc' : '')} title=${d.calc ? 'aus unseren Einzeln und Doppeln gezählt' : ''}>${d.res[0]}:${d.res[1]}${d.calc ? '*' : ''}</b>`;
  const gameRow = (g: LigaGame) => html`<div class="fxg"><span class="small mut">${g.kind === 'doppel' ? 'Doppel' : 'Einzel'}</span>
    <span>${g.names} <span class="mut">gegen</span> ${g.opponent}</span>
    <b class=${won(g) ? 'fxw' : 'fxl'}>${g.s.legsW}:${g.s.legsP - g.s.legsW}</b>
    <span class="small mut r">Ø ${g.s.darts ? fmt((g.s.pts / g.s.darts) * 3, 2) : '–'}</span></div>`;
  return html`
    <div class="kpis">
      <div class="card kpi"><span>Gespielt</span><div class="num">${played.length} / ${days.length}</div></div>
      <div class="card kpi"><span>Siege · Unentsch. · Niederl.</span><div class="num">${tally.w} · ${tally.u} · ${tally.l}</div></div>
      <div class="card kpi"><span>Nächster Spieltag</span><div class="num fxn">${next ? html`${date(next.d)}<br><span class="mut">${next.home ? 'gegen' : 'bei'} ${next.opp}</span>` : '–'}</div></div>
    </div>
    <div class="card fx">${[...(next ? [next] : []), ...[...played].reverse(), ...days.filter(d => !d.done && d !== next)].map(d => {
      const open = q.open === `${ev}:${d.key}`, can = d.games.length > 0;
      return html`<div class="fxr ${d.done ? '' : 'todo'} ${d === next ? 'nx' : ''}">
        <button class="fxh" ?disabled=${!can} @click=${() => { q.open = open ? null : `${ev}:${d.key}`; rerender(); }}>
          <span class="fxd1"><b>${date(d.d, !d.done)}</b>${d.r ? html`<br><span class="small mut">${d.r}</span>` : nothing}</span>
          <span class="fxo"><span class="small mut">${d.home ? 'Heim gegen' : 'Auswärts bei'}</span><br><b>${d.opp}</b></span>
          <span class="fxs">${res(d)}${can ? html`<span class="small mut"> ${open ? '▴' : '▾'}</span>` : nothing}</span>
        </button>
        ${open ? html`<div class="fxgs">${[...d.games].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'einzel' ? -1 : 1)).map(gameRow)}</div>` : nothing}
      </div>`;
    })}</div>
    <p class="mut small">Spieltage von ${ourTeam} laut 3K. Ein Tipp auf einen gespielten Spieltag zeigt unsere Einzel und Doppel mit Legs und Schnitt.
      ${days.some(d => d.calc) ? html`* = 3K liefert keinen Endstand, er ist aus unseren gespeicherten Einzeln und Doppeln gezählt.` : nothing}</p>`;
}

async function doSync() {
  if (syncBusy()) { toast('Der Abgleich läuft schon im Hintergrund. Bitte die App offen lassen, die Zeile unten zeigt, wenn er fertig ist.'); return; }
  toast('Abgleich mit 3K läuft …');
  try {
    let r = await syncLiga(true), total = r?.matches ?? 0, vis = r?.visits ?? 0;
    for (let i = 0; r?.partial && i < 20; i++) {
      toast(`Abgleich läuft … bisher ${total} Spieltage übernommen${vis ? `, ${vis} Spiele mit Aufnahmen` : ''}`);
      r = await syncLiga(false);
      total += r?.matches ?? 0; vis += r?.visits ?? 0;
    }
    if (r) { r.matches = total; r.visits = vis; }
    if (r?.errors?.length) toast('Abgleich mit Hinweisen: ' + r.errors[0]);
    else toast(r?.skipped ? `Kein neuer Abgleich nötig (${r.skipped})` : `Abgleich fertig: ${r?.matches ?? 0} Spieltage, ${r?.fixtures ?? 0} Termine${r?.newPlayers?.length ? `, ${r.newPlayers.length} neue Spieler` : ''}${r?.visits ? `, Aufnahmen für ${r.visits} Spiele` : ''}`);
  } catch (e) { toast((e as Error).message); }
  rerender();
}

function syncLine() {
  const s = S.sync, when = s?.finished ? new Date(s.finished).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : null;
  return html`<div class="sync small mut"><span>Daten von portal.3k-darts.com${when ? ` · zuletzt abgeglichen ${when}` : ' · noch nicht abgeglichen'}.
    ${s?.partial ? html`<b class="down">Der erste Abgleich ist noch nicht vollständig${isAdmin() ? ', bitte „Jetzt abgleichen“ klicken' : ''}.</b>` : 'Aktualisiert sich automatisch alle paar Stunden.'}
    ${s?.errors?.length ? html`<b class="down">Hinweis: ${s.errors[0]}</b>` : nothing}</span>
    ${isAdmin() ? html`<button @click=${doSync}>Jetzt abgleichen</button>` : nothing}</div>`;
}

export function ligenView() {
  const q = L();
  // aktuelle Ligen der Mannschaften, dahinter frühere Saisons (Archiv), soweit Daten vorliegen
  const cur = (S.teams.filter(t => t.threek_event) as (Team & { threek_event: number })[]).map(t => ({ ev: t.threek_event, league: t.league, name: t.name, tid: t.id as string | null, old: false }));
  const old = S.seasons.filter(s => (S.snapshots[String(s.event_id)]?.statistics || S.snapshots[String(s.event_id)]?.fixtures || S.ligaGames?.some(g => g.eventId === s.event_id)) && !cur.some(c => c.ev === s.event_id))
    .map(s => ({ ev: s.event_id, league: s.label, name: S.allTeams.find(t => t.id === s.team_id)?.name ?? '', tid: s.team_id, old: true }));
  const teams = [...cur, ...old];
  if (!teams.length) return html`<div class="head"><h2>Ligen</h2></div><p class="card">Für die Mannschaften sind noch keine 3K-Ligen hinterlegt.</p>`;
  if (!q.ev || !teams.some(t => t.ev === q.ev)) q.ev = teams[0].ev;
  const team = teams.find(t => t.ev === q.ev)!, snap = S.snapshots[String(q.ev)] ?? {};
  const ourTeam = snap.meta?.team ?? team.name;
  const all = rowsOf(snap, ourTeam);
  const pool = all.filter(r => q.typ === 'a' || (q.typ === 'd') === r.dbl);
  const mu = adjust(pool);
  let rows = pool.filter(r => r.g >= q.minG && (q.team !== 'ours' || r.ours) && (!q.q || r.n.toLowerCase().includes(q.q.toLowerCase())));
  const val = (r: Row, c: Col) => { const v = r[c.k] as number; return c.per && q.per ? (r.g ? v / r.g : NaN) : v; };
  const sc = COLS.find(c => c.k === q.sort) ?? COLS[6];
  rows = [...rows].sort((a, b) => {
    const x = val(a, sc), y = val(b, sc);
    if (typeof x === 'string' || typeof y === 'string') return String(x).localeCompare(String(y), 'de') * -q.dir;
    return ((Number.isFinite(x) ? x : -1e9) - (Number.isFinite(y) ? y : -1e9)) * q.dir;
  });
  const maxG = Math.max(1, ...pool.map(r => r.g));
  const cell = (r: Row, c: Col) => {
    if (c.k === 'n') return r.n;
    if (c.k === 't') return r.t;
    const v = val(r, c);
    if (typeof v === 'number' && !Number.isFinite(v)) return '–';
    return c.per && q.per ? fmt(v, 2) : c.dec !== undefined ? fmt(v, c.dec) : String(v ?? '–');
  };
  const seg = <V,>(cur: V, vals: [V, string][], set: (v: V) => void) => html`<div class="seg">${vals.map(([v, l]) => html`<button class=${cur === v ? 'on' : ''} @click=${() => { set(v); rerender(); }}>${l}</button>`)}</div>`;
  const perf = (snap.performance ?? []).filter(c => c.e.length);
  return html`<div class="head"><h2>Ligen</h2>${seg(q.ev, cur.map(t => [t.ev, t.league] as [number, string]), v => { q.ev = v; })}</div>
    ${old.length ? html`<div class="ctl"><label class="small mut" style="display:flex;gap:8px;align-items:center">Frühere Saisons
      <select @change=${(e: Event) => { const v = Number((e.target as HTMLSelectElement).value); if (v) { q.ev = v; rerender(); } }}>
        <option value="">– auswählen –</option>${old.map(o => html`<option value=${o.ev} ?selected=${o.ev === q.ev}>${o.league}</option>`)}</select></label></div>` : nothing}
    ${team.old ? html`<p class="sync small mut">Archiv: ${team.league}. Diese Saison ist abgeschlossen und wird nicht mehr abgeglichen.</p>` : syncLine()}
    <div class="ctl">${seg(q.view, [['days', 'Spieltage'], ['players', 'Spielerwerte']], v => { q.view = v; })}</div>
    ${q.view === 'days' ? daysView(q.ev, snap, team.tid, ourTeam) : !snap.statistics ? html`<p class="card">Für ${team.league} liegen noch keine Daten vor. ${isAdmin() ? 'Mit „Jetzt abgleichen“ holst du sie von 3K.' : 'Sie werden beim nächsten Abgleich geholt.'}</p>` : html`
    <div class="kpis">
      <div class="card kpi"><span>Liga-Ø ${q.typ === 'd' ? '(Doppel)' : q.typ === 's' ? '(Einzel)' : ''}</span><div class="num">${fmt(mu, 2)}</div></div>
      <div class="card kpi"><span>Spieler in der Liste</span><div class="num">${rows.length}</div></div>
      ${(() => { const o = pool.filter(r => r.ours); const s = o.reduce((a, r) => a + r.s, 0), d = o.reduce((a, r) => a + r.k, 0); return html`<div class="card kpi"><span>Ø ${ourTeam}</span><div class="num">${d ? fmt((s / d) * 3, 2) : '–'}</div></div>`; })()}
    </div>
    <div class="ctl lgctl">
      ${seg(q.team, [['ours', ourTeam], ['all', 'Ganze Liga']], v => { q.team = v; })}
      ${seg(q.typ, [['s', 'Einzel'], ['d', 'Doppel'], ['a', 'Alle']], v => { q.typ = v; })}
      ${seg(q.per, [[false, 'Gesamt'], [true, 'Pro Spiel']], v => { q.per = v; })}
      <label class="rng">Mindestens ${q.minG} Spiele <input type="range" min="0" max=${maxG} .value=${String(q.minG)} @input=${(e: Event) => { q.minG = Number((e.target as HTMLInputElement).value); rerender(); }}></label>
      <input type="search" placeholder="Spieler suchen" .value=${q.q} @input=${(e: Event) => { q.q = (e.target as HTMLInputElement).value; rerender(); }}>
    </div>
    <div class="card lgwrap"><table class="t lgt"><thead><tr><th class="r">#</th>${COLS.map(c => html`<th class=${c.left ? '' : 'r'}><button class="th" @click=${() => { if (q.sort === c.k) q.dir = -q.dir; else { q.sort = c.k; q.dir = c.left ? 1 : -1; } rerender(); }}>${c.l}${q.sort === c.k ? (q.dir < 0 ? ' ▾' : ' ▴') : ''}</button></th>`)}</tr></thead>
      <tbody>${rows.map((r, i) => html`<tr class=${r.ours ? 'ours' : ''}><td class="r">${i + 1}</td>${COLS.map(c => html`<td class=${c.left ? '' : 'r'}>${cell(r, c)}</td>`)}</tr>`)}</tbody></table></div>
    <p class="mut small"><b>Ø ber.</b> = bereinigter Schnitt: Wer wenige Spiele hat, wird zum Liga-Schnitt gezogen (Gewicht 3 Spiele). So sind Spieler mit unterschiedlich vielen Spielen vergleichbar. <b>Max. Finish</b> = höchstes Finish.</p>
    ${perf.length ? html`<section class="card ts"><h3>Bestleistungen</h3><div class="perfs">${perf.map(c => html`<div><div class="lg">${c.n}</div>
      ${[...c.e].sort((a, b) => (c.t === 'SG' || c.t === 'SGD' ? a[1] - b[1] : b[2] - a[2] || b[1] - a[1])).slice(0, 8).map(e => html`<div class="gm1 ${String(e[0]).toLowerCase().split(' & ').some(n => all.some(r => r.ours && r.n.toLowerCase() === n)) ? 'ours' : ''}"><span>${e[0]}</span><b>${c.t === 'HS' && c.min === c.max ? `${e[2]}×` : `${e[1]}${e[2] > 1 ? ` (${e[2]}×)` : ''}`}</b></div>`)}</div>`)}</div></section>` : nothing}`}`;
}
