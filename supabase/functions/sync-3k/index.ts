// Abgleich mit 3K Darts: Kader, offene Ligaspiele, Ligawerte je Spieltag für eigene Spieler,
// ligaweite Statistik und Bestleistungen. Wird von der App angestoßen (höchstens alle 6 Stunden,
// Admins jederzeit). Arbeitet in Etappen: was in einem Lauf nicht fertig wird, folgt im nächsten.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { adminClient, cors, json, publishableKey } from '../_shared/util.ts';
import { bands, sumBands, type Bands } from '../_shared/bands.ts';
import { findPlayer, nm, plain, sameName } from '../_shared/names.ts';

const MIN_INTERVAL_MS = 6 * 3600e3;
/** Solange eine frühere Saison noch nicht ganz übernommen ist */
const PENDING_INTERVAL_MS = 15 * 60e3;
const BUDGET_MS = 95_000;

type Any = Record<string, any>;

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let lastCall = 0;

/** Höflicher Abruf: höchstens etwa 3 Anfragen pro Sekunde, bei „zu viele Anfragen“ (429) warten und erneut versuchen */
async function get(url: string): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + 350 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json', Origin: 'https://portal.3k-darts.com', Referer: 'https://portal.3k-darts.com/' } });
      if ((r.status === 429 || r.status >= 500) && attempt < 4) {
        const ra = Number(r.headers.get('Retry-After'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 20) * 1000 : 1500 * 2 ** attempt);
        continue;
      }
      if (!r.ok) throw new Error(`${r.status} bei ${url.replace(/^https:\/\//, '')}`);
      return await r.json();
    } finally { clearTimeout(timer); }
  }
}

/** In kleinen Gruppen parallel abrufen, um 3K nicht zu überlasten */
async function pool<T, R>(items: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await f(items[k]); }
  }));
  return out;
}

const iso = (s?: string) => (s ? s.replace(/\+0000$/, 'Z') : s);
const venueText = (v: Any | undefined) => v ? [v.locationStreet, [v.locationPostalCode, v.locationCity].filter(Boolean).join(' ')].filter(Boolean).join(', ') : null;

function x01FromStats(rows: Any[]) {
  const m = rows.filter(r => r.type === 'MATCH'), legs = rows.filter(r => r.type === 'LEG' && r.won);
  const sum = (k: string) => m.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const best = legs.length ? Math.min(...legs.map(r => r.dartsTotal)) : 0;
  return {
    pts: sum('scoreTotal'), darts: sum('dartsTotal'), f9p: sum('scoreFirst9'), f9d: sum('dartsFirst9'),
    n100: sum('count100') + sum('count130'), n140: sum('count140') + sum('count170'), n180: sum('count180'),
    coH: sum('legCount'), coD: sum('checkDarts'), hi: Math.max(0, ...m.map(r => Number(r.checkoutMax) || 0)),
    best, legsW: sum('legCount'), legsP: sum('legCount') + sum('legCountOpponent'),
  };
}

/** Werte je Leg in Spielreihenfolge: Darts, Punkte, gewonnen, Checkout */
function legsFromStats(rows: Any[]) {
  return legRows(rows).map(r => ({ d: Number(r.dartsTotal) || 0, s: Number(r.scoreTotal) || 0, w: !!r.won, co: r.won ? Number(r.checkoutMax) || null : null }));
}
/** LEG-Zeilen in Spielreihenfolge (Satz, dann Leg) */
function legRows(rows: Any[]) {
  const legNo = (r: Any) => Number(r.legIndex ?? r.legNr ?? r.legNo ?? r.leg ?? r.legNumber ?? NaN);
  const setNo = (r: Any) => Number(r.setIndex ?? 0) || 0;
  return rows.filter(r => r.type === 'LEG').map((r, i) => ({ r, i }))
    .sort((a, b) => (setNo(a.r) - setNo(b.r)) || (legNo(a.r) - legNo(b.r)) || a.i - b.i).map(x => x.r);
}
const sideStats = (rows: Any[]) => ({ ...x01FromStats(rows), ...bands(visitsFromStats(rows)), legs: legsFromStats(rows) });

/** Feld eines Darts aus 3K (dartN + multiplicatorN); null, wenn 3K die einzelnen Darts nicht kennt */
function dart3k(v: number, m: number) {
  if (!m) return '–';
  if (v === 25) return m === 2 ? 'Bull' : '25';
  return `${m === 3 ? 'T' : m === 2 ? 'D' : 'S'}${v}`;
}
/**
 * Aufnahmen je Leg aus statisticThrows (nur bei Vereinen mit der 3K-Software; sonst leer).
 * Aufnahme = { p: Punkte, n: Darts, t: Felder, falls 3K sie einzeln erfasst hat }
 */
function visitsFromStats(rows: Any[]) {
  return legRows(rows).map(r => (Array.isArray(r.statisticThrows) ? [...r.statisticThrows] : [])
    .sort((a: Any, b: Any) => (Number(a.indexInLeg) || 0) - (Number(b.indexInLeg) || 0))
    .map((t: Any) => {
      const ds = [1, 2, 3].map(k => [Number(t[`dart${k}`]) || 0, Number(t[`multiplicator${k}`]) || 0]);
      const n = Number(t.numberOfDarts) || 3;
      const known = ds.some(([v, m]) => v && m);
      return { p: Number(t.total) || 0, n, ...(known ? { t: ds.slice(0, n).map(([v, m]) => dart3k(v, m)) } : {}) };
    }));
}
/**
 * Spalte visits eines Spiels. Ohne Aufnahmen steht in none, warum: 'rows' = keine Zeilen zum Namen gefunden,
 * 'throws' = Zeilen da, aber 3K hat keine Aufnahmen (Verein ohne 3K-Software).
 */
function visitsCol(rows: Any[], orows: Any[]) {
  const s = visitsFromStats(rows), o = visitsFromStats(orows);
  if (s.some(l => l.length)) return { s, ...(o.some(l => l.length) ? { o } : {}) };
  return { none: legRows(rows).length ? 'throws' : 'rows' };
}

/** Endstand eines Spieltags aus den Feldern von 3K (Paare wie „…Home“/„…Guest“), bevorzugt Spielpunkte vor Legs */
function matchResult(m: Any): { h: number; g: number; k: string } | null {
  const pairs: [string, number, number][] = [];
  for (const src of [m, m.result].filter(x => x && typeof x === 'object')) {
    for (const k of Object.keys(src)) {
      const b = k.match(/^(.*)Home$/)?.[1];
      if (b === undefined) continue;
      const h = src[k], g = src[b + 'Guest'] ?? src[b + 'Away'];
      if (typeof h === 'number' && typeof g === 'number') pairs.push([b || 'home', h, g]);
    }
  }
  if (!pairs.length) return null;
  const rank = (k: string) => [/^(points|result|score|matchPoints)/i, /(game|match|set)s?(won|count)?$/i, /leg/i].findIndex(r => r.test(k));
  const best = pairs.filter(p => !/^(bye|id|participant|seed|rank)/i.test(p[0]))
    .sort((a, b) => ((rank(a[0]) + 4) % 4) - ((rank(b[0]) + 4) % 4))[0];
  return best ? { h: best[1], g: best[2], k: best[0] } : null;
}

/** Spieltage der Mannschaft, ligaweite Statistik und Bestleistungen für den Reiter „Ligen“ */
async function leagueData(db: SupabaseClient, t: Any, B: string, ev: number, me: number, p: Any) {
  const at = new Date().toISOString();
  try {
    const fixtures = (p.matches ?? []).filter((m: Any) => !m.byeHome && !m.byeAway && m.participantHome && m.participantGuest).map((m: Any) => {
      const home = m.participantHome.id === me, done = m.statusCd === 'FINISH';
      const r = done ? matchResult(m) : null;
      return { id: m.id, nr: m.gameNr ?? null, r: m.round?.name ?? null, d: iso(m.datePlanned) ?? null, e: iso(m.endDate) ?? null, done, home,
        opp: nm((home ? m.participantGuest : m.participantHome).displayName ?? ''), res: r ? (home ? [r.h, r.g] : [r.g, r.h]) : null, rk: r?.k ?? null };
    }).sort((a: Any, b: Any) => String(a.d ?? '').localeCompare(String(b.d ?? '')) || (a.nr ?? 0) - (b.nr ?? 0));
    await db.from('league_snapshots').upsert({ event_id: ev, kind: 'fixtures', team_id: t.id, data: fixtures, fetched_at: at }, { onConflict: 'event_id,kind' });
  } catch { /* Spieltage sind Zusatz, der Abgleich läuft weiter */ }
  const [st, pf] = await Promise.all([get(`${B}/event/${ev}/statistics`), get(`${B}/event/${ev}/performance`)]);
  const cols = ['n', 't', 'g', 'w', 'd', 'lw', 'll', 'k', 's', 'k9', 's9', 'c100', 'c140', 'c180', 'hf', 'c80'];
  const rows = (st as Any[]).map(r => [nm(r.displayName), r.team?.name ?? '', r.matchesTotal, r.matchesWon, r.matchesDraw, r.legCount, r.legCountOpponent,
    r.dartsTotal, r.scoreTotal, r.dartsFirst9, r.scoreFirst9, (r.count100 ?? 0) + (r.count130 ?? 0), (r.count140 ?? 0) + (r.count170 ?? 0), r.count180, r.checkoutMax, (r.count80 ?? 0) + (r.count90 ?? 0)]);
  const perf = (pf.performanceCatalog ?? []).map((c: Any) => ({ t: c.performanceTypeCd, n: c.name, min: c.min, max: c.max,
    e: (c.playerPerformances ?? []).map((e: Any) => [nm(e.participant?.displayName ?? ''), e.value, e.count]) }));
  const dt = (st as Any[]).reduce((a, r) => a + (r.dartsTotal || 0), 0), sc = (st as Any[]).reduce((a, r) => a + (r.scoreTotal || 0), 0);
  await db.from('league_snapshots').upsert([
    { event_id: ev, kind: 'statistics', team_id: t.id, data: { cols, rows }, fetched_at: at },
    { event_id: ev, kind: 'performance', team_id: t.id, data: perf, fetched_at: at },
    { event_id: ev, kind: 'meta', team_id: t.id, data: { team: nm(p.participant?.displayName ?? ''), avg: dt ? (sc / dt) * 3 : null, org: t.threek_org }, fetched_at: at },
  ], { onConflict: 'event_id,kind' });
}

async function runSync(db: SupabaseClient, deadline: number) {
  const res = { teams: [] as string[], newPlayers: [] as string[], fixtures: 0, matches: 0, ligaRows: 0, games: 0, unknown: [] as string[], partial: false, errors: [] as string[], visits: 0 };
  const { data: teams } = await db.from('teams').select('*').not('threek_event', 'is', null).eq('archived', false);
  const { data: players } = await db.from('players').select('id, name, archived, aliases').is('owner', null);   // ohne eigene Spieler der Mitglieder
  const byName = new Map<string, string>();
  // Aliase (nach dem Zusammenführen doppelter Spieler) zeigen auf denselben Spieler
  for (const p of players ?? []) if (!p.archived) for (const n of [p.name, ...(p.aliases ?? [])]) byName.set(nm(n).toLowerCase(), p.id);
  const unknown = new Set<string>();
  const todo: { t: Any; B: string; ev: number; me: number; p: Any; /** frühere Saison, wird einmalig übernommen */ past?: boolean }[] = [];

  for (const t of teams ?? []) {
    const B = `https://${t.threek_backend}/api/v1/frontend`, ev = t.threek_event, me = t.threek_participant;
    try {
      const p = await get(`${B}/participant/${me}`);
      res.teams.push(t.league);

      // Kader (nach einem Saisonwechsel: wer im neuen 3K-Kader fehlt, wird aus der Mannschaft genommen)
      const roster: string[] = [];
      for (const tm of p.participant?.teamSeason?.teamMembers ?? []) {
        const name = nm(tm.member?.player?.firstnameLastname ?? tm.displayName ?? '');
        if (!name) continue;
        let pid = byName.get(name.toLowerCase());
        if (!pid) {
          const { data, error } = await db.rpc('sync_create_player', { p_name: name });
          if (error) { res.errors.push(`${name}: ${error.message}`); continue; }
          pid = data as string; byName.set(name.toLowerCase(), pid); res.newPlayers.push(name);
        }
        await db.from('team_members').upsert({ team_id: t.id, player_id: pid }, { onConflict: 'team_id,player_id', ignoreDuplicates: true });
        roster.push(pid);
        await db.from('players').update({ kind: 'liga' }).eq('id', pid).eq('kind', 'mitglied');
      }

      if (t.roster_reset && roster.length) {
        await db.from('team_members').delete().eq('team_id', t.id).not('player_id', 'in', `(${roster.join(',')})`);
        await db.from('teams').update({ roster_reset: false }).eq('id', t.id);
      }

      // Offene Spiele
      const venues = new Map<number, Any>();
      venues.set(me, p.participant?.teamSeason?.playingVenue);
      for (const m of p.matches ?? []) {
        if (m.statusCd === 'FINISH' || m.byeHome || m.byeAway || !m.participantGuest) continue;
        const home = m.participantHome.id === me, opp = home ? m.participantGuest : m.participantHome;
        const vid = home ? me : opp.id;
        if (!venues.has(vid)) { try { venues.set(vid, (await get(`${B}/participant/${vid}`)).participant?.teamSeason?.playingVenue); } catch { venues.set(vid, undefined); } }
        const v = venues.get(vid);
        const { error } = await db.from('matches').upsert({
          id: `3k:${ev}-${m.gameNr}`, team_id: t.id, starts_at: iso(m.datePlanned), home, opponent: nm(opp.displayName),
          venue: v?.name ?? null, address: venueText(v), competition: 'Liga', source: '3k', updated_at: new Date().toISOString(),
        }, { onConflict: 'id' });
        if (error) res.errors.push(error.message); else res.fixtures++;
      }

      await leagueData(db, t, B, ev, me, p);

      todo.push({ t, B, ev, me, p });
    } catch (e) {
      res.errors.push(`${t.league}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Frühere Saisons: nach den laufenden Ligen. Spieler, die nicht mehr im Verein sind, werden nicht neu angelegt.
  const { data: past } = await db.from('league_seasons').select('*').not('threek_participant', 'is', null).eq('imported', false).order('event_id', { ascending: false });
  for (const q of past ?? []) {
    if (Date.now() > deadline) { res.partial = true; break; }
    const B = `https://${q.threek_backend}/api/v1/frontend`, ev = q.event_id, me = q.threek_participant, t = { id: q.team_id, league: q.label, threek_org: q.threek_org };
    try {
      const p = await get(`${B}/participant/${me}`);
      const { data: has } = await db.from('league_snapshots').select('event_id').eq('event_id', ev).eq('kind', 'statistics').maybeSingle();
      if (!has) await leagueData(db, t, B, ev, me, p);
      todo.push({ t, B, ev, me, p, past: true });
    } catch (e) { res.errors.push(`${t.league}: ${e instanceof Error ? e.message : String(e)}`); }
  }

  // Zweiter Durchgang: Ligawerte je gespieltem Spieltag (Einzel zusammengefasst je Spieler)
  // und jedes Einzel und Doppel für sich (liga_games, für „Bestes Einzel / Doppel“)
  for (const { t, B, ev, me, p, past } of todo) {
    let complete = true;
    try {
      const { data: done } = await db.from('threek_synced').select('match_id, games_done').eq('event_id', ev);
      // Spieltage von vor liga_games (games_done = false) werden einmal erneut abgerufen
      const seen = new Set((done ?? []).filter(d => d.games_done).map(d => Number(d.match_id)));
      const finished = (p.matches ?? []).filter((m: Any) => m.statusCd === 'FINISH' && !m.byeHome && !m.byeAway && !seen.has(m.id))
        .sort((a: Any, b: Any) => String(a.endDate ?? a.datePlanned).localeCompare(String(b.endDate ?? b.datePlanned)));
      for (const m of finished) {
        if (Date.now() > deadline) { res.partial = true; complete = false; break; }
        try {
        const side = m.participantHome.id === me ? 'participantHome' : 'participantGuest';
        const opp = side === 'participantHome' ? m.participantGuest : m.participantHome;
        const report: Any[] = await get(`${B}/event/${ev}/match/${m.id}/report`);
        const oside = side === 'participantHome' ? 'participantGuest' : 'participantHome';
        // Einzel (EZ) und Doppel (Paarung „A & B“ bei 3K)
        const isDbl = (g: Any) => nm(g[side]?.displayName ?? '').includes(' & ');
        const games = report.filter(g => g.statusCd === 'FINISH' && (g.matchTypeCd === 'EZ' || isDbl(g)));
        const stats = await pool(games, 1, async g => {
          const name = nm(g[side]?.displayName ?? ''), oname = nm(g[oside]?.displayName ?? '');
          // ?throws=1: nur so liefert 3K die einzelnen Aufnahmen (statisticThrows), wie das Scoreboard im Portal
          const s = await get(`${B}/event/${ev}/match/${g.id}/statistics?throws=1`);
          const all: Any[] = s.statistics ?? [];
          return { g, name, oname, dbl: isDbl(g), rows: all.filter(r => nm(r.displayName) === name), orows: all.filter(r => nm(r.displayName) === oname) };
        });
        const per = new Map<string, Any[]>(), perBands = new Map<string, Bands[]>();
        for (const s of stats) if (s.name && !s.dbl) {
          per.set(s.name, [...(per.get(s.name) ?? []), ...s.rows]);
          perBands.set(s.name, [...(perBands.get(s.name) ?? []), bands(visitsFromStats(s.rows))]);
        }
        const day = String(m.endDate ?? iso(m.datePlanned) ?? '').slice(0, 10);
        const label = `${m.round?.name ?? 'Ligaspiel'} · ${side === 'participantHome' ? 'gegen' : 'bei'} ${nm(opp?.displayName ?? '')}`;
        for (const s of stats) {
          if (!s.name || !s.rows.some(r => r.type === 'MATCH')) continue;
          const pids: string[] = [];
          for (const n of s.name.split(' & ').map(nm)) { const pid = findPlayer(byName, n); if (pid) pids.push(pid); else if (!past) unknown.add(n); }
          if (!pids.length) continue;
          const { error } = await db.from('liga_games').upsert({
            id: `3k:${s.g.id}`, event_id: ev, match_id: m.id, team_id: t.id, played_on: day, kind: s.dbl ? 'doppel' : 'einzel',
            players: pids, names: s.name.split(' & ').map(n => (byName.has(nm(n).toLowerCase()) ? nm(n) : plain(n))).join(' & '), opponent: s.oname, label, summary: sideStats(s.rows), opp: s.orows.length ? sideStats(s.orows) : null, visits: visitsCol(s.rows, s.orows),
          }, { onConflict: 'id' });
          if (error) res.errors.push(error.message); else res.games++;
        }
        for (const [name, rows] of per) {
          const pid = findPlayer(byName, name);
          if (!pid) { if (!past) unknown.add(name); continue; }
          const { error } = await db.from('liga_stats').upsert({
            id: `3k:${m.id}:${pid}`, player_id: pid, team_id: t.id, played_on: day, summary: { ...x01FromStats(rows), ...sumBands(perBands.get(name) ?? []) },
            label,
            games: rows.filter(r => r.type === 'MATCH').length,
          }, { onConflict: 'id' });
          if (error) res.errors.push(error.message); else res.ligaRows++;
        }
        await db.from('threek_synced').upsert({ match_id: m.id, event_id: ev, games_done: true });
        res.matches++;
        } catch (e) {
          // Spieltag beim nächsten Lauf erneut versuchen
          res.errors.push(`${t.league}: ${e instanceof Error ? e.message : String(e)}`);
          complete = false;
          if (past) continue;   // ein defekter alter Spieltag hält die übrigen nicht auf
          res.partial = true;
          break;
        }
      }

      if (past && complete) await db.from('league_seasons').update({ imported: true }).eq('event_id', ev);
    } catch (e) {
      res.errors.push(`${t.league}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!res.partial) await backfillVisits(db, deadline, res);
  res.unknown = [...unknown];
  return res;
}

/** Aufnahmen eines Ligaspiels direkt bei 3K holen und speichern */
async function fetchVisits(db: SupabaseClient, g: Any, teams: Any[]) {
  const h = teams.find(t => t.id === g.team_id)?.threek_backend ?? teams.find(t => t.threek_event === g.event_id)?.threek_backend;
  if (!h) return { visits: { none: 'rows' } };
  const st = await get(`https://${h}/api/v1/frontend/event/${g.event_id}/match/${String(g.id).slice(3)}/statistics?throws=1`);
  const all: Any[] = st?.statistics ?? [];
  const visits = visitsCol(all.filter(r => sameName(r.displayName, g.names)), all.filter(r => sameName(r.displayName, g.opponent)));
  const { error } = await db.from('liga_games').update({ visits }).eq('id', g.id);
  if (error) throw new Error(error.message);
  return { visits };
}

/**
 * Aufnahmen für Spiele nachladen, die vor dieser Funktion übernommen wurden (neueste zuerst, so viele die Zeit erlaubt;
 * der Rest folgt beim nächsten Lauf). Ändert nur die Spalte visits, nie die Statistik.
 */
async function backfillVisits(db: SupabaseClient, deadline: number, res: { partial: boolean; errors: string[]; visits: number }) {
  const { data: todo } = await db.from('liga_games').select('id, event_id, team_id, names, opponent').is('visits', null)
    .order('played_on', { ascending: false }).limit(300);
  if (!todo?.length) return;
  const { data: teams } = await db.from('teams').select('id, threek_backend, threek_event');
  let fails = 0;
  for (const g of todo) {
    if (Date.now() > deadline - 20_000) { res.partial = true; return; }   // Luft für den letzten Abruf lassen
    try {
      const { visits } = await fetchVisits(db, g, teams ?? []);
      if ('s' in visits) res.visits++;
    } catch (e) {
      // ein einzelnes Spiel darf das Nachladen nicht aufhalten; nach mehreren Fehlern beim nächsten Lauf weiter
      res.errors.push(`Aufnahmen ${g.id}: ${e instanceof Error ? e.message : String(e)}`);
      if (++fails >= 3) return;
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
    });
    const { data: who } = await caller.rpc('whoami');
    if (!who || (!who.player && !who.device)) return json({ error: 'Nicht angemeldet' }, 401);
    const body = await req.json().catch(() => ({}));
    const force = !!body?.force && !!who.admin;

    const db = adminClient();
    // Aufnahmen eines einzelnen Ligaspiels (beim Öffnen in der App, wenn sie noch fehlen)
    if (typeof body?.visits === 'string') {
      const { data: g } = await db.from('liga_games').select('id, event_id, team_id, names, opponent').eq('id', body.visits).maybeSingle();
      if (!g) return json({ error: 'Spiel nicht gefunden' }, 404);
      const { data: teams } = await db.from('teams').select('id, threek_backend, threek_event');
      try { return json(await fetchVisits(db, g, teams ?? [])); }
      catch (e) { return json({ error: e instanceof Error ? e.message : String(e) }, 502); }
    }
    const { data: last } = await db.from('app_settings').select('value').eq('key', 'threek_last_sync').maybeSingle();
    const lv = (last?.value ?? {}) as Any, started = lv.started ? Date.parse(lv.started) : 0;
    if (lv.running && Date.now() - started < 3 * 60e3) return json({ skipped: 'läuft bereits', last: lv });
    const { count: open } = await db.from('league_seasons').select('event_id', { count: 'exact', head: true }).not('threek_participant', 'is', null).eq('imported', false);
    if (!force && !lv.partial && Date.now() - started < (open ? PENDING_INTERVAL_MS : MIN_INTERVAL_MS)) return json({ skipped: 'kürzlich abgeglichen', last: lv });

    const now = new Date().toISOString();
    await db.from('app_settings').upsert({ key: 'threek_last_sync', value: { ...lv, started: now, running: true } });
    const result = await runSync(db, Date.now() + BUDGET_MS);
    const status = { started: now, finished: new Date().toISOString(), running: false, ...result };
    await db.from('app_settings').upsert({ key: 'threek_last_sync', value: status });
    return json(status);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
