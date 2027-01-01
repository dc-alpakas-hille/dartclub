/**
 * Nur für Tests und Vorführung (MOCK=1): ersetzt Supabase durch eine Datenbank im Speicher.
 * Bildet die Teile der API nach, die die App nutzt, inklusive der RPC-Funktionen.
 */
import { summarize, x01VisitFromTotal } from '../domain/engine';
import type { Game } from '../domain/types';

type Row = Record<string, any>;
const DB: Record<string, Row[]> = {};
const KEY = 'dartclub.mockdb';

function seed() {
  const P = (id: string, name: string, kind: string, admin = false) => ({ id, name, kind, is_admin: admin, pin: '1234', pin_must_change: false, guest_day: null, archived: false, auth_user: 'u-' + id });
  DB.teams = [
    { id: 'odl', name: 'DC Alpakas Hille', league: 'ODL Division 1', need: 4, sort: 1, threek_event: 1001, threek_org: 5 },
    { id: 'mkla', name: 'DC Alpakas Hille', league: 'MKL A Liga', need: 4, sort: 2, threek_event: 1002, threek_org: 6 },
    { id: 'mklc', name: 'DC Alpakas Hille 2', league: 'MKL C Liga', need: 4, sort: 3 },
  ];
  DB.players = [P('p0', 'Gerrit', 'liga', true), P('p1', 'Jonas Brandt', 'liga'), P('p2', 'Sven Hartmann', 'liga'), P('p3', 'Lena Vogt', 'liga'), P('p4', 'Kai Rohlfing', 'liga'), P('p5', 'Frank Oevermann', 'mitglied')];
  DB.team_members = [['odl', 'p0'], ['odl', 'p1'], ['odl', 'p2'], ['mkla', 'p0'], ['mkla', 'p3'], ['mklc', 'p3'], ['mklc', 'p4']].map(([team_id, player_id]) => ({ team_id, player_id, captain: team_id === 'mkla' && player_id === 'p3' }));
  DB.lineups = [];
  const day = (n: number, h = 19, m = 30) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(h, m, 0, 0); return d.toISOString(); };
  DB.matches = [
    { id: 'm1', team_id: 'odl', starts_at: day(3, 20, 0), home: true, opponent: 'DSC Warmsen', venue: 'DC Alpakas Hille Arena', address: 'Schulstraße 18a, 32479 Hille', competition: 'Liga' },
    { id: 'm2', team_id: 'mkla', starts_at: day(5), home: false, opponent: 'Dart Devils Espelkamp', venue: 'Vereinsheim', address: 'Espelkamp', competition: 'Liga' },
    { id: 'm3', team_id: 'mklc', starts_at: day(9), home: true, opponent: 'DC Börninghausen', venue: null, address: null, competition: 'Pokal' },
  ];
  DB.rsvps = [{ match_id: 'm1', player_id: 'p1', status: 'y' }, { match_id: 'm1', player_id: 'p2', status: 'm' }];
  DB.games = []; DB.game_players = []; DB.visits = []; DB.liga_stats = []; DB.liga_games = []; DB.autodarts_games = []; DB.autodarts_links = []; DB.tournaments = []; DB.tournament_results = [];
  DB.devices = [];
  // Mittwochs-Trainingsturnier mit offener Anmeldung
  const wed = new Date(); wed.setDate(wed.getDate() + ((3 - wed.getDay() + 7) % 7));
  const wd = `${wed.getFullYear()}-${String(wed.getMonth() + 1).padStart(2, '0')}-${String(wed.getDate()).padStart(2, '0')}`;
  DB.tournaments.push({ id: 'aaaaaaaa-0000-4000-8000-000000000001', name: `Trainingsturnier ${wd.slice(8)}.${wd.slice(5, 7)}.${wd.slice(0, 4)}`, played_on: wd, status: 'open', kind: 'weekly',
    entrants: ['p1', 'p2', 'p3', 'p4'], created_by: null, deleted: false,
    config: { fmt: 'liga', groups: 2, adv: 2, bo: { grp: 5, r: 5, qf: 5, sf: 7, f: 7 }, start: 501, dout: true, boards: 2, seed: 'avg', auto: true } });
  // Verlauf: ein paar 501-Spiele pro Spieler über 60 Tage
  let k = 0;
  for (const [pid, base] of [['p0', 58], ['p1', 54], ['p2', 63], ['p3', 46]] as [string, number][]) {
    for (let d = 60; d > 0; d -= 6) {
      const g: Game = { id: `h${k++}`, type: 'x01', cfg: { start: 501, legs: 1, dout: true }, pids: [pid], visits: [], startedAt: '', inputMode: 'visit' };
      const a = base + (60 - d) / 12 + ((k * 37) % 9) - 4;
      while (true) {
        const rest = g.visits.reduce((r, v) => r - v.score, 501);
        if (rest <= 40 && rest % 2 === 0) { g.visits.push(x01VisitFromTotal(g, rest, 2, 2)); break; }
        const sc = Math.min(Math.round(a + ((g.visits.length * 13 + k) % 30) - 15), rest - 32);
        g.visits.push(x01VisitFromTotal(g, Math.max(0, [163, 166, 169, 172, 173, 175, 176, 178, 179].includes(sc) ? sc - 1 : sc)));
      }
      const at = new Date(); at.setDate(at.getDate() - d);
      DB.games.push({ id: g.id, type: 'x01', cfg: g.cfg, source: 'training', tournament_id: null, complete: true, started_at: at.toISOString() });
      DB.game_players.push({ game_id: g.id, player_id: pid, won: true, summary: summarize(g)[pid] });
    }
  }
  DB.liga_stats = [{ id: 'l1', player_id: 'p0', team_id: 'odl', played_on: new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10), summary: { pts: 1503, darts: 81, f9p: 170, f9d: 9, n60: 7, n80: 4, n100: 3, n140: 1, n180: 0, coH: 3, coD: 8, hi: 64, best: 21, legsW: 3, legsP: 4 } }];
  // Einzelne Ligaspiele (Einzel und Doppel) wie aus dem 3K-Abgleich
  const ago = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const side = (legs: [number, number, boolean, number | null][], x: { f9p: number; n100: number; n140: number; n180: number }) => {
    const w = legs.filter(l => l[2]);
    return { pts: legs.reduce((a, l) => a + l[1], 0), darts: legs.reduce((a, l) => a + l[0], 0), f9p: x.f9p, f9d: legs.length * 9, n100: x.n100, n140: x.n140, n180: x.n180,
      coH: w.length, coD: 0, hi: Math.max(0, ...w.map(l => l[3] ?? 0)), best: w.length ? Math.min(...w.map(l => l[0])) : 0, legsW: w.length, legsP: legs.length,
      legs: legs.map(([d, s, ok, co]) => ({ d, s, w: ok, co })) };
  };
  // Aufnahmen wie aus 3K statisticThrows (nur Summen je Aufnahme)
  const gen3k = (legs: { d: number; s: number; w: boolean; co: number | null }[]) => legs.map(l => {
    const k = Math.ceil(l.d / 3), rest = l.w ? l.s - (l.co ?? 0) : l.s, m = l.w ? k - 1 : k;
    const vs = Array.from({ length: m }, (_, i) => ({ p: Math.floor(rest / m) + (i < rest % m ? 1 : 0), n: 3 }));
    if (l.w) vs.push({ p: l.co ?? 0, n: l.d - 3 * (k - 1) });
    return vs;
  });
  DB.liga_games = [
    { id: 'lg1', event_id: 1001, match_id: 1, team_id: 'odl', played_on: ago(20), kind: 'doppel', players: ['p0', 'p1'], names: 'Gerrit & Jonas Brandt', opponent: 'Ole Kamp & Timo Rehse', label: 'Spieltag 8 · gegen DSC Warmsen',
      summary: side([[17, 501, true, 40], [27, 501, true, 8], [21, 461, false, null], [11, 501, true, 56]], { f9p: 1213, n100: 9, n140: 1, n180: 1 }),
      opp: side([[15, 406, false, null], [27, 453, false, null], [20, 501, true, 60], [12, 264, false, null]], { f9p: 937, n100: 5, n140: 1, n180: 0 }) },
    { id: 'lg2', event_id: 1001, match_id: 2, team_id: 'odl', played_on: ago(34), kind: 'doppel', players: ['p0', 'p2'], names: 'Gerrit & Sven Hartmann', opponent: 'Paul Vogt & Rico Heine', label: 'Spieltag 6 · bei Steel Kings Minden',
      summary: side([[21, 501, true, 32], [24, 501, true, 40], [24, 501, true, 16]], { f9p: 760, n100: 4, n140: 1, n180: 0 }),
      opp: side([[21, 380, false, null], [24, 441, false, null], [21, 402, false, null]], { f9p: 640, n100: 2, n140: 0, n180: 0 }) },
    { id: 'lg3', event_id: 1001, match_id: 1, team_id: 'odl', played_on: ago(20), kind: 'einzel', players: ['p0'], names: 'Gerrit', opponent: 'Ole Kamp', label: 'Spieltag 8 · gegen DSC Warmsen',
      summary: side([[18, 501, true, 64], [21, 501, true, 40], [18, 430, false, null], [24, 501, true, 20]], { f9p: 850, n100: 6, n140: 2, n180: 0 }),
      opp: side([[18, 371, false, null], [21, 420, false, null], [21, 501, true, 36], [24, 455, false, null]], { f9p: 730, n100: 4, n140: 1, n180: 0 }) },
    { id: 'lg4', event_id: 1001, match_id: 2, team_id: 'odl', played_on: ago(34), kind: 'einzel', players: ['p0'], names: 'Gerrit', opponent: 'Rico Heine', label: 'Spieltag 6 · bei Steel Kings Minden',
      summary: side([[15, 501, true, 81], [27, 420, false, null], [30, 501, true, 32], [27, 380, false, null], [24, 501, true, 40]], { f9p: 820, n100: 5, n140: 2, n180: 1 }),
      opp: side([[15, 280, false, null], [24, 501, true, 40], [30, 430, false, null], [27, 501, true, 25], [24, 401, false, null]], { f9p: 760, n100: 4, n140: 1, n180: 0 }) },
    { id: 'lg5', event_id: 1001, match_id: 1, team_id: 'odl', played_on: ago(20), kind: 'einzel', players: ['p1'], names: 'Jonas Brandt', opponent: 'Timo Rehse', label: 'Spieltag 8 · gegen DSC Warmsen',
      summary: side([[21, 501, true, 40], [24, 501, true, 36], [18, 501, true, 100]], { f9p: 780, n100: 5, n140: 1, n180: 0 }),
      opp: side([[21, 360, false, null], [24, 410, false, null], [18, 300, false, null]], { f9p: 600, n100: 2, n140: 0, n180: 0 }) },
    { id: 'lg6', event_id: 1001, match_id: 2, team_id: 'odl', played_on: ago(34), kind: 'einzel', players: ['p2'], names: 'Sven Hartmann', opponent: 'Paul Vogt', label: 'Spieltag 6 · bei Steel Kings Minden',
      summary: side([[13, 501, true, 121], [27, 450, false, null], [24, 501, true, 40], [30, 501, true, 16]], { f9p: 870, n100: 6, n140: 2, n180: 1 }),
      opp: side([[12, 290, false, null], [27, 501, true, 20], [24, 420, false, null], [30, 470, false, null]], { f9p: 700, n100: 3, n140: 1, n180: 0 }) },
  ];
  for (const g of DB.liga_games) if (g.id === 'lg1' || g.id === 'lg3') g.visits = { s: gen3k(g.summary.legs), o: gen3k(g.opp.legs) };
  DB.app_settings = [{ key: 'club_code', value: 'ALPAKA' }];
  // Beispiel-Ligastatistik (erfundene Spieler)
  const cols = ['n', 't', 'g', 'w', 'd', 'lw', 'll', 'k', 's', 'k9', 's9', 'c100', 'c140', 'c180', 'hf'];
  const names = [['Gerrit', 'DC Alpakas Hille'], ['Jonas Brandt', 'DC Alpakas Hille'], ['Sven Hartmann', 'DC Alpakas Hille'], ['Ole Kamp', 'DSC Warmsen'], ['Timo Rehse', 'DSC Warmsen'], ['Paul Vogt', 'Steel Kings Minden'], ['Rico Heine', 'Steel Kings Minden'], ['Gerrit & Jonas Brandt', 'DC Alpakas Hille']];
  const rows = names.map(([n, tm], i) => { const g = 3 + ((i * 7) % 14), k = g * 70, a = 48 + ((i * 13) % 17); return [n, tm, g, Math.round(g * 0.55), 0, g * 2, g, k, Math.round((a * k) / 3), g * 18, Math.round(((a + 4) * g * 18) / 3), g * 2, Math.round(g / 2), i % 3, 60 + i * 9]; });
  DB.league_snapshots = [
    { event_id: 1001, kind: 'statistics', data: { cols, rows }, fetched_at: new Date().toISOString() },
    { event_id: 1001, kind: 'performance', data: [{ t: 'HS', n: "Highscore '180'", min: 180, max: 180, e: [['Sven Hartmann', 180, 3], ['Ole Kamp', 180, 1]] }, { t: 'HF', n: "Highfinish '100 - 170'", min: 100, max: 170, e: [['Gerrit', 121, 1], ['Paul Vogt', 140, 1]] }, { t: 'SGD', n: 'Shortgame Doppel', min: 0, max: 18, e: [['Gerrit & Jonas Brandt', 11, 1], ['Gerrit & Jonas Brandt', 17, 1]] }] },
    { event_id: 1001, kind: 'fixtures', data: [
      { id: 3, nr: 3, r: 'Spieltag 4', d: day(-48, 20, 0), done: true, home: true, opp: 'Bulls Lübbecke', res: [10, 6] },
      { id: 4, nr: 4, r: 'Spieltag 5', d: day(-41, 20, 0), done: true, home: false, opp: 'DC Rahden', res: [8, 8] },
      { id: 2, nr: 6, r: 'Spieltag 6', d: day(-34, 20, 0), done: true, home: false, opp: 'Steel Kings Minden', res: null },
      { id: 5, nr: 7, r: 'Spieltag 7', d: day(-27, 20, 0), done: true, home: true, opp: 'Pfeilwerk Petershagen', res: [5, 11] },
      { id: 1, nr: 8, r: 'Spieltag 8', d: day(-20, 20, 0), done: true, home: true, opp: 'DSC Warmsen', res: [11, 5] },
      { id: 6, nr: 9, r: 'Spieltag 9', d: day(3, 20, 0), done: false, home: true, opp: 'DSC Warmsen', res: null },
      { id: 7, nr: 10, r: 'Spieltag 10', d: day(17, 20, 0), done: false, home: false, opp: 'Bulls Lübbecke', res: null },
    ] },
    { event_id: 1001, kind: 'meta', data: { team: 'DC Alpakas Hille', avg: 52.3, org: 5 } },
  ];
}

function load() {
  try { const s = localStorage.getItem(KEY); if (s) { Object.assign(DB, JSON.parse(s)); return; } } catch { /* neu */ }
  seed();
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch { /* egal */ } };
load();

// ------------------------------------------------------------------ Sitzung
let session: { uid: string } | null = (() => { try { const s = localStorage.getItem(KEY + '.session'); return s ? JSON.parse(s) : null; } catch { return null; } })();
const setSession = (s: typeof session) => { session = s; try { localStorage.setItem(KEY + '.session', JSON.stringify(s)); } catch { /* egal */ } };
const curPlayer = () => DB.players.find(p => p.auth_user === session?.uid && !p.archived);
const isMember = () => !!curPlayer() || DB.devices.some(d => d.auth_user === session?.uid);
const isAdmin = () => !!curPlayer()?.is_admin;
const ok = (data: unknown) => ({ data, error: null, status: 200 });
const err = (message: string, code = 'P0001') => ({ data: null, error: { message, code }, status: code === '42501' ? 401 : 400 });
const tokens = new Map<string, string>();

// ------------------------------------------------------------------ Abfragen
const PUBLIC_PLAYER = ['id', 'name', 'kind', 'is_admin', 'pin_must_change', 'guest_day', 'archived', 'hide_training', 'hide_autodarts', 'owner', 'count_private'];
// Sichtbarkeit wie die Regeln in 20261225000034_privacy.sql
const hidden = (pid: string, k: 'hide_training' | 'hide_autodarts') => pid !== curPlayer()?.id && !!DB.players.find(p => p.id === pid)?.[k];
const gameShared = (id: string) => DB.games.some(g => g.id === id && (g.source === 'tournament' || (g.private_by && g.private_by === curPlayer()?.id))) || DB.game_players.some(x => x.game_id === id && x.player_id === curPlayer()?.id);
// Eigene Spieler und private Spiele wie in 20261225000035_own_players.sql
const rowVisible = (x: Row) => {
  const p = DB.players.find(q => q.id === x.player_id);
  if (p?.owner && p.owner !== curPlayer()?.id) return false;
  if (gameShared(x.game_id)) return true;
  return !hidden(x.player_id, 'hide_training') && (!DB.games.find(g => g.id === x.game_id)?.private_by || !!p?.count_private);
};
class Query implements PromiseLike<any> {
  private filters: ((r: Row) => boolean)[] = [];
  private ord: { col: string; asc: boolean } | null = null;
  private rng: [number, number] | null = null;
  private op: 'select' | 'upsert' | 'update' | 'delete' = 'select';
  private payload: any; private cols = '*';
  constructor(private table: string) {}
  select(cols = '*') { this.cols = cols; return this; }
  order(col: string, o?: { ascending?: boolean }) { this.ord = { col, asc: o?.ascending !== false }; return this; }
  range(a: number, b: number) { this.rng = [a, b]; return this; }
  eq(c: string, v: unknown) { this.filters.push(r => r[c] === v); return this; }
  not(c: string, _is: 'is', _v: null) { this.filters.push(r => r[c] != null); return this; }
  gte(c: string, v: any) { this.filters.push(r => r[c] >= v); return this; }
  match(m: Row) { for (const [k, v] of Object.entries(m)) this.eq(k, v); return this; }
  single() { return this; }
  upsert(row: Row) { this.op = 'upsert'; this.payload = row; return this; }
  update(v: Row) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }
  then<A, B>(res?: ((v: any) => A | PromiseLike<A>) | null, rej?: ((e: any) => B | PromiseLike<B>) | null) {
    return Promise.resolve().then(() => this.run()).then(res, rej);
  }
  private run() {
    if (!session) return err('JWT fehlt', '42501');
    const t = (DB[this.table] ??= []);
    if (this.op === 'select') {
      if (!isMember()) return ok([]);
      let rows = t.filter(r => this.filters.every(f => f(r)));
      if (this.table === 'players') rows = rows.filter(r => !r.owner || r.owner === curPlayer()?.id);
      if (this.table === 'board_recog') rows = rows.filter(r => r.account === session!.uid);
      if (this.table === 'autodarts_games') rows = rows.filter(r => !hidden(r.player_id, 'hide_autodarts'));
      if (this.table === 'game_players' || this.table === 'visits') rows = rows.filter(rowVisible);
      if (this.table === 'games') rows = rows.filter(g => { const ps = DB.game_players.filter(x => x.game_id === g.id); return !ps.length || ps.some(rowVisible); });
      if (this.table === 'tournaments') rows = rows.filter(r => !r.deleted || this.filters.length);
      if (this.ord) { const { col, asc } = this.ord; rows = [...rows].sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * (asc ? 1 : -1)); }
      if (this.rng) rows = rows.slice(this.rng[0], this.rng[1] + 1);
      if (this.table === 'players') rows = rows.map(r => Object.fromEntries(PUBLIC_PLAYER.map(k => [k, r[k]])));
      if (this.table === 'games' && this.cols.includes('game_players'))
        rows = rows.map(g => ({ ...g, private: !!g.private_by, game_players: DB.game_players.filter(x => x.game_id === g.id && rowVisible(x)) }));
      return ok(rows);
    }
    const adminTables = ['teams', 'players', 'team_members', 'matches'];
    if (adminTables.includes(this.table) && !isAdmin()) return err('Keine Berechtigung (RLS)', '42501');
    if (!isMember()) return err('Keine Berechtigung (RLS)', '42501');
    if (this.op === 'upsert') {
      const keys = this.table === 'tournament_results' ? ['tournament_id', 'match_key'] : this.table === 'team_members' ? ['team_id', 'player_id'] : this.table === 'board_recog' ? ['account', 'rig', 'day'] : ['id'];
      if (this.table === 'board_recog') this.payload = { account: session.uid, ...this.payload };
      const i = t.findIndex(r => keys.every(k => r[k] === this.payload[k]));
      if (i >= 0) t[i] = { ...t[i], ...this.payload }; else t.push({ ...this.payload });
    } else if (this.op === 'update') {
      t.filter(r => this.filters.every(f => f(r))).forEach(r => Object.assign(r, this.payload));
    } else {
      DB[this.table] = t.filter(r => !this.filters.every(f => f(r)));
    }
    save();
    return ok(null);
  }
}

// ------------------------------------------------------------------ RPC
const canManage = (matchId: string) => {
  const m = DB.matches.find(x => x.id === matchId);
  return isAdmin() || !!(m && DB.team_members.some(t => t.team_id === m.team_id && t.captain && t.player_id === curPlayer()?.id));
};
const RPC: Record<string, (a: any) => { data: unknown; error: any }> = {
  login_names: a => (a.p_code === 'ALPAKA' ? ok(DB.players.filter(p => !p.archived && p.kind !== 'gast').map(p => ({ id: p.id, name: p.name }))) : err('Vereinscode falsch')),
  sync_status: () => ok({ finished: new Date().toISOString(), matches: 0 }),
  whoami: () => ok({ player: curPlayer()?.id ?? null, admin: isAdmin(), device: DB.devices.find(d => d.auth_user === session?.uid)?.name ?? null }),
  is_admin: () => ok(isAdmin()),
  current_player: () => ok(curPlayer()?.id ?? null),
  verify_pin: a => ok(DB.players.find(p => p.id === a.p_player)?.pin === a.p_pin),
  set_pin: a => { const p = curPlayer(); if (!p) return err('nicht angemeldet'); if (!/^\d{4,8}$/.test(a.p_new)) return err('PIN muss aus 4 bis 8 Ziffern bestehen'); p.pin = a.p_new; p.pin_must_change = false; return ok(null); },
  own_player_save: a => {
    const me = curPlayer(); if (!me) return err('nur mit eigener Anmeldung', '42501');
    const p = DB.players.find(x => x.id === a.p_id);
    if (p && p.owner !== me.id) return err('keine Berechtigung', '42501');
    if (p) p.name = a.p_name;
    else DB.players.push({ id: a.p_id, name: a.p_name, kind: 'gast', is_admin: false, pin: null, pin_must_change: false, guest_day: new Date().toISOString().slice(0, 10), archived: false, auth_user: null, owner: me.id });
    return ok(null);
  },
  own_player_delete: a => {
    if (!DB.players.some(p => p.id === a.p_id && p.owner && p.owner === curPlayer()?.id)) return err('keine Berechtigung', '42501');
    DB.players = DB.players.filter(p => p.id !== a.p_id);
    DB.game_players = DB.game_players.filter(x => x.player_id !== a.p_id); DB.visits = DB.visits.filter(x => x.player_id !== a.p_id);
    DB.games = DB.games.filter(g => !g.private_by || DB.game_players.some(x => x.game_id === g.id));
    return ok(null);
  },
  set_count_private: a => { const p = curPlayer(); if (!p) return err('nicht angemeldet', '42501'); p.count_private = !!a.p_on; return ok(null); },
  set_privacy: a => { const p = curPlayer(); if (!p) return err('nicht angemeldet', '42501'); p.hide_training = !!a.p_training; p.hide_autodarts = !!a.p_autodarts; return ok(null); },
  reset_pin: a => { if (!isAdmin()) return err('nur für Admins', '42501'); const p = DB.players.find(x => x.id === a.p_player)!; p.pin = '1234'; p.pin_must_change = true; return ok(null); },
  set_rsvp: a => {
    const self = curPlayer()?.id === a.p_player;
    if (!self && !canManage(a.p_match)) { if (!a.p_pin) return err('keine Berechtigung', '42501'); if (DB.players.find(p => p.id === a.p_player)?.pin !== a.p_pin) return ok('pin'); }
    const m = DB.matches.find(x => x.id === a.p_match);
    if (!m || !DB.team_members.some(t => t.team_id === m.team_id && t.player_id === a.p_player)) return err('nicht im Kader dieser Mannschaft');
    DB.rsvps = DB.rsvps.filter(r => !(r.match_id === a.p_match && r.player_id === a.p_player));
    if (a.p_status) DB.rsvps.push({ match_id: a.p_match, player_id: a.p_player, status: a.p_status });
    return ok('ok');
  },
  team_save: a => {
    if (!isAdmin()) return err('nur für Admins', '42501');
    DB.league_seasons ??= [];
    if (!a.p_id) {
      let id = a.p_league.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'team', k = 1; const base = id;
      while (DB.teams.some(t => t.id === id)) id = base + '-' + ++k;
      DB.teams.push({ id, name: a.p_name, league: a.p_league, need: a.p_need, sort: DB.teams.length, threek_event: a.p_event, threek_participant: a.p_participant, threek_org: a.p_org, threek_backend: a.p_backend, archived: false });
      return ok(id);
    }
    const t = DB.teams.find(x => x.id === a.p_id); if (!t) return err('Mannschaft nicht gefunden');
    if (t.threek_event && t.threek_event !== a.p_event) DB.league_seasons.push({ event_id: t.threek_event, team_id: t.id, label: a.p_old_label || t.league, archived_at: new Date().toISOString() });
    Object.assign(t, { name: a.p_name, league: a.p_league, need: a.p_need, threek_event: a.p_event, threek_participant: a.p_participant, threek_org: a.p_org, threek_backend: a.p_backend });
    return ok(t.id);
  },
  team_archive: a => {
    if (!isAdmin()) return err('nur für Admins', '42501');
    const t = DB.teams.find(x => x.id === a.p_id); if (!t) return err('Mannschaft nicht gefunden');
    t.archived = a.p_on; return ok(null);
  },
  calendar_token: a => (isMember() ? ok(a.p_renew ? 'neu' + Math.random().toString(16).slice(2, 10) : 'demo-token') : err('keine Berechtigung', '42501')),
  event_save: a => {
    if (!isAdmin()) return err('nur für Admins', '42501');
    const p = a.p; DB.club_events ??= [];
    DB.club_events = DB.club_events.filter((e: any) => e.id !== p.id);
    DB.club_events.push({ id: p.id, title: p.title, starts_at: p.starts_at, ends_at: p.ends_at || null, location: p.location || null, details: p.details || null, rsvp: p.rsvp, updated_at: new Date().toISOString() });
    return ok(null);
  },
  event_delete: a => { if (!isAdmin()) return err('nur für Admins', '42501'); DB.club_events = (DB.club_events ?? []).filter((e: any) => e.id !== a.p_id); return ok(null); },
  event_rsvp: a => {
    DB.event_rsvps = (DB.event_rsvps ?? []).filter((r: any) => !(r.event_id === a.p_event && r.player_id === a.p_player));
    if (a.p_status) DB.event_rsvps.push({ event_id: a.p_event, player_id: a.p_player, status: a.p_status });
    return ok('ok');
  },
  viewer_token: a => (isAdmin() ? ok(a.p_renew ? 'neu' + Math.random().toString(16).slice(2, 10) : 'demotv') : err('nur für Admins', '42501')),
  viewer_code: () => (isAdmin() ? ok('123456') : err('nur für Admins', '42501')),
  viewer_redeem: a => (a.p_code === '123456' ? ok('demotv') : ok(null)),
  viewer_live: a => {
    if (a.p_token !== 'demotv') return err('Zuschauer-Link ungültig', '42501');
    const live = (DB.live_games ?? []) as any[];
    const ids = new Set(live.flatMap(l => l.state.pids));
    return ok({ live, names: Object.fromEntries(DB.players.filter(p => ids.has(p.id)).map(p => [p.id, p.name])),
      tournaments: Object.fromEntries((DB.tournaments ?? []).filter((t: any) => live.some(l => l.tournament_id === t.id)).map((t: any) => [t.id, t.name])) });
  },
  live_put: a => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    const p = a.p; DB.live_games ??= [];
    DB.live_games = DB.live_games.filter(r => r.id !== p.id);
    DB.live_games.push({ id: p.id, tournament_id: p.tournament_id || null, match_key: p.match_key, type: p.type, state: p.state, started_at: p.started_at, updated_at: new Date().toISOString() });
    return ok(null);
  },
  live_end: a => { DB.live_games = (DB.live_games ?? []).filter(r => r.id !== a.p_id); return ok(null); },
  delete_game: a => {
    const own = DB.games.find(g => g.id === a.p_id)?.private_by;
    if (own ? own !== curPlayer()?.id : !isAdmin()) return err('keine Berechtigung', '42501');
    DB.tournament_results = DB.tournament_results.filter(r => r.game_id !== a.p_id);
    DB.games = DB.games.filter(g => g.id !== a.p_id); DB.game_players = DB.game_players.filter(g => g.game_id !== a.p_id); DB.visits = DB.visits.filter(v => v.game_id !== a.p_id);
    return ok(null);
  },
  tour_register: a => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    const t = DB.tournaments.find(x => x.id === a.p_tour && !x.deleted);
    if (!t) return err('Turnier nicht gefunden');
    if (t.status !== 'open') return err('Das Turnier läuft schon, die Anmeldung ist geschlossen');
    t.entrants = a.p_on ? (t.entrants.includes(a.p_player) ? t.entrants : [...t.entrants, a.p_player]) : t.entrants.filter((x: string) => x !== a.p_player);
    return ok(t.entrants);
  },
  merge_players: a => {
    if (!isAdmin()) return err('nur für Admins', '42501');
    const f = DB.players.find(x => x.id === a.p_from), i = DB.players.find(x => x.id === a.p_into);
    if (!f || !i || f === i) return err('Bitte zwei verschiedene Spieler wählen');
    for (const tm of DB.team_members.filter(x => x.player_id === f.id)) if (!DB.team_members.some(x => x.team_id === tm.team_id && x.player_id === i.id)) tm.player_id = i.id;
    DB.team_members = DB.team_members.filter(x => x.player_id !== f.id);
    for (const t of ['rsvps', 'game_players', 'visits', 'liga_stats']) for (const r of DB[t] ?? []) if (r.player_id === f.id) r.player_id = i.id;
    for (const r of DB.liga_games ?? []) r.players = r.players.map((x: string) => (x === f.id ? i.id : x));
    i.aliases = [...(i.aliases ?? []), f.name];
    DB.players = DB.players.filter(x => x.id !== f.id);
    return ok(null);
  },
  tour_groups: a => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    const t = DB.tournaments.find(x => x.id === a.p_tour && !x.deleted);
    if (!t) return err('Turnier nicht gefunden');
    t.config = { ...t.config, fixed: a.p_fixed, pk: true };
    return ok(null);
  },
  tour_roster: a => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    const t = DB.tournaments.find(x => x.id === a.p_tour && !x.deleted);
    if (!t) return err('Turnier nicht gefunden');
    t.config = { ...t.config, withdrawn: a.p_withdrawn ?? [], subs: a.p_subs ?? {} };
    return ok(null);
  },
  tour_add_entrant: a => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    const t = DB.tournaments.find(x => x.id === a.p_tour && !x.deleted);
    if (!t) return err('Turnier nicht gefunden');
    if (t.status !== 'running') return err('Das Turnier ist noch nicht gestartet, bitte normal anmelden');
    const inside = [...t.entrants, ...Object.values(t.config.pairs ?? {})];
    if (inside.includes(a.p_player) || (a.p_partner && inside.includes(a.p_partner))) return err('Ist schon im Turnier');
    t.entrants = [...t.entrants, a.p_player];
    t.config = { ...t.config, pk: true, ...(a.p_partner ? { pairs: { ...t.config.pairs, [a.p_player]: a.p_partner } } : {}) };
    return ok(t.entrants);
  },
  tour_configure: a => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    const t = DB.tournaments.find(x => x.id === a.p_tour && !x.deleted);
    if (!t) return err('Turnier nicht gefunden');
    if (DB.tournament_results.some(r => r.tournament_id === t.id && r.la != null)) return err('Es sind schon Ergebnisse eingetragen, das Format lässt sich nicht mehr ändern');
    if (a.p_entrants) {
      if ([...a.p_entrants].sort().join() !== [...t.entrants].sort().join()) return err('Die Teilnehmerliste hat sich gerade geändert, bitte nochmal versuchen');
      DB.tournament_results = DB.tournament_results.filter(r => r.tournament_id !== t.id);
      t.entrants = a.p_entrants;
    }
    t.config = a.p_cfg; if (a.p_start) t.status = 'running';
    return ok(null);
  },
  set_lineup: a => {
    if (!canManage(a.p_match)) return err('nur Kapitäne oder Admins', '42501');
    const m = DB.matches.find(x => x.id === a.p_match);
    if (!m || (a.p_on && !DB.team_members.some(t => t.player_id === a.p_player))) return err('Spieler steht in keinem Mannschaftskader');
    DB.lineups = (DB.lineups ?? []).filter(r => !(r.match_id === a.p_match && r.player_id === a.p_player));
    if (a.p_on) DB.lineups.push({ match_id: a.p_match, player_id: a.p_player });
    return ok(null);
  },
  set_captain: a => {
    if (!isAdmin()) return err('nur für Admins', '42501');
    const t = DB.team_members.find(x => x.team_id === a.p_team && x.player_id === a.p_player);
    if (!t) return err('nicht im Kader dieser Mannschaft');
    t.captain = a.p_on; return ok(null);
  },
  create_player: a => {
    if (a.p_kind === 'gast' ? !isMember() : !isAdmin()) return err('keine Berechtigung', '42501');
    if (!DB.players.some(p => p.id === a.p_id)) {
      DB.players.push({ id: a.p_id, name: a.p_name, kind: a.p_kind, is_admin: false, pin: a.p_kind === 'gast' ? null : '1234', pin_must_change: a.p_kind !== 'gast', guest_day: a.p_kind === 'gast' ? new Date().toISOString().slice(0, 10) : null, archived: false, auth_user: null });
      if (a.p_kind === 'liga') for (const t of a.p_teams) DB.team_members.push({ team_id: t, player_id: a.p_id });
    }
    return ok(a.p_id);
  },
  convert_guest: a => { if (!isAdmin()) return err('nur für Admins', '42501'); const p = DB.players.find(x => x.id === a.p_player)!; Object.assign(p, { kind: 'mitglied', guest_day: null, pin: '1234', pin_must_change: true }); return ok(null); },
  save_game: ({ p }) => {
    if (!isMember()) return err('nicht angemeldet', '42501');
    if (DB.games.some(g => g.id === p.id)) return ok(null);
    DB.games.push({ id: p.id, type: p.type, cfg: p.cfg, source: p.source, tournament_id: p.tournament_id, complete: p.complete, started_at: p.started_at, input_mode: p.input_mode, in_stats: p.in_stats !== false, private_by: p.players.map((x: any) => DB.players.find(q => q.id === x.player_id)?.owner).find(Boolean) ?? null });
    for (const x of p.players) DB.game_players.push({ game_id: p.id, ...x });
    for (const v of p.visits) DB.visits.push({ game_id: p.id, ...v });
    if (p.result && p.tournament_id) {
      const r = DB.tournament_results.find(x => x.tournament_id === p.tournament_id && x.match_key === p.match_key);
      if (!r) DB.tournament_results.push({ tournament_id: p.tournament_id, match_key: p.match_key, ...p.result, game_id: p.id });
      else if (r.la == null) Object.assign(r, p.result, { game_id: p.id });
    }
    return ok(null);
  },
};

export const configured = true;
export const anonKey = 'mock';
export const functionUrl = (name: string) => `https://beispiel.supabase.co/functions/v1/${name}`;
export const sb = {
  from: (t: string) => new Query(t),
  rpc: (fn: string, args: any = {}) => Promise.resolve().then(() => {
    if (!session && fn !== 'login_names' && fn !== 'viewer_live' && fn !== 'viewer_redeem') return err('JWT fehlt', '42501');
    const r = RPC[fn]?.(args) ?? err('Unbekannte Funktion ' + fn);
    save();
    return r;
  }),
  auth: {
    getSession: async () => ({ data: { session: session ? { access_token: session.uid } : null } }),
    verifyOtp: async ({ token_hash }: { token_hash: string }) => {
      const uid = tokens.get(token_hash);
      if (!uid) return { error: { message: 'Token ungültig' } };
      tokens.delete(token_hash); setSession({ uid }); return { error: null };
    },
    signOut: async () => { setSession(null); return { error: null }; },
  },
  channel: () => { const c = { on: () => c, subscribe: () => c }; return c; },
} as any;

export async function invoke(name: string, body: any): Promise<{ ok: boolean; status: number; json: any }> {
  const fail = (status: number, error: string) => ({ ok: false, status, json: { error } });
  const tok = (uid: string) => { const t = crypto.randomUUID(); tokens.set(t, uid); return { ok: true, status: 200, json: { token_hash: t } }; };
  if (name === 'pin-login') {
    if (body.code !== 'ALPAKA') return fail(403, 'Vereinscode falsch');
    const p = DB.players.find(x => x.id === body.player_id);
    if (!p || p.pin !== body.pin) return fail(401, 'PIN falsch');
    p.auth_user ??= 'u-' + p.id; save();
    return tok(p.auth_user);
  }
  if (name === 'autodarts') {
    // Demo: jede E-Mail, Code 123456 (oder irgendein Passwort) verbindet und bringt drei Beispielspiele
    const pid = curPlayer()?.id;
    if (!pid) return fail(401, 'Bitte mit deinem Spielerkonto anmelden');
    DB.autodarts_links ??= []; DB.autodarts_games ??= [];
    const link = DB.autodarts_links.find((l: any) => l.player_id === pid);
    const st = (l: any) => l ? { connected: true, name: l.ad_name, last_sync: l.last_sync, last_result: l.last_result } : { connected: false };
    const okj = (json: any) => ({ ok: true, status: 200, json });
    if (body.action === 'status') return okj(st(link));
    if (body.action === 'code') return String(body.email ?? '').includes('@') ? okj({ sent: true }) : fail(400, 'Bitte die E-Mail-Adresse deines Autodarts-Kontos eingeben');
    if (body.action === 'verify' || body.action === 'login') {
      if (body.action === 'verify' && String(body.code).trim() !== '123456') return fail(400, 'Der Code stimmt nicht oder ist abgelaufen. (Demo: 123456)');
      const day = (n: number) => new Date(Date.now() - n * 864e5);
      const mk = (n: number, opp: string | null, won: boolean | null, legs: string, x: any) => ({ id: `ad:demo-${pid}-${n}`, player_id: pid, played_at: day(n).toISOString(), played_on: day(n).toISOString().slice(0, 10), base_score: 501, opponent: opp, kind: 'Online', won, legs, summary: x });
      // Aufnahmen je Leg wie von Autodarts (Demo: Punkte gleichmäßig verteilt, das 11-Darts-Leg mit allen Würfen)
      const gen = (legs: { d: number; s: number; w: boolean; co: number | null }[]) => legs.map(l => {
        const k = Math.ceil(l.d / 3), last = l.d - 3 * (k - 1), rest = l.w ? l.s - (l.co ?? 0) : l.s, m = l.w ? k - 1 : k;
        const vs = Array.from({ length: m }, (_, i) => ({ p: Math.floor(rest / m) + (i < rest % m ? 1 : 0), n: 3 }));
        if (l.w) vs.push({ p: l.co ?? 0, n: last }); else if (vs.length) vs[vs.length - 1].n = last;
        return vs;
      });
      const v11 = [{ p: 180, n: 3, t: ['T20', 'T20', 'T20'] }, { p: 140, n: 3, t: ['T20', 'T20', 'D10'] }, { p: 81, n: 3, t: ['T19', 'S12', 'S12'] }, { p: 100, n: 2, t: ['T20', 'D20'] }];
      const games = [
        { ...mk(2, 'dartfan_77', true, '3:1', { pts: 1915, darts: 96, f9p: 1160, f9d: 36, n100: 7, n140: 3, n180: 1, coH: 3, coD: 9, hi: 100, best: 11, legsW: 3, legsP: 4,
          legs: [{ d: 27, s: 501, w: true, co: 40 }, { d: 30, s: 420, w: false, co: null }, { d: 28, s: 501, w: true, co: 76 }, { d: 11, s: 501, w: true, co: 100 }] }),
          opp: { pts: 1823, darts: 100, f9p: 700, f9d: 36, n100: 3, n140: 1, n180: 0, coH: 1, coD: 6, hi: 32, best: 30, legsW: 1, legsP: 4,
          legs: [{ d: 27, s: 460, w: false, co: null }, { d: 30, s: 501, w: true, co: 32 }, { d: 27, s: 441, w: false, co: null }, { d: 12, s: 259, w: false, co: null }] } },
        mk(5, 'Marco_180', true, '3:2', { pts: 2505, darts: 132, f9p: 1003, f9d: 45, n100: 9, n140: 2, n180: 0, coH: 5, coD: 14, hi: 64, best: 21, legsW: 3, legsP: 5 }),
        mk(1, 'tvwborussia', false, '0:0', { pts: 185, darts: 6, f9p: 185, f9d: 6, n100: 1, n140: 0, n180: 0, coH: 0, coD: 0, hi: 0, best: 0, legsW: 0, legsP: 1 }),
        mk(9, 'steeltip_sam', false, '1:3', { pts: 1630, darts: 93, f9p: 690, f9d: 36, n100: 5, n140: 1, n180: 0, coH: 1, coD: 6, hi: 40, best: 24, legsW: 1, legsP: 4 }),
      ];
      const g0: any = games[0];
      g0.visits = { s: [...gen(g0.summary.legs.slice(0, 3)), v11], o: gen(g0.opp.legs) };
      const known = new Set(DB.autodarts_games.map((g: any) => g.id));
      const fresh = games.filter(g => !known.has(g.id));
      DB.autodarts_games.push(...fresh);
      const l = { player_id: pid, ad_name: String(body.email).split('@')[0], last_sync: new Date().toISOString(), last_result: { added: fresh.length, skipped: 0, partial: false, errors: [] } };
      DB.autodarts_links = [...DB.autodarts_links.filter((x: any) => x.player_id !== pid), l]; save();
      return okj({ ...st(l), result: l.last_result });
    }
    if (body.action === 'sync') {
      if (!link) return fail(409, 'Kein Autodarts-Konto verbunden');
      link.last_sync = new Date().toISOString(); link.last_result = { added: 0, skipped: 0, partial: false, errors: [] }; save();
      return okj({ ...st(link), result: link.last_result });
    }
    if (body.action === 'disconnect') {
      DB.autodarts_links = DB.autodarts_links.filter((x: any) => x.player_id !== pid);
      if (body.purge) DB.autodarts_games = DB.autodarts_games.filter((g: any) => g.player_id !== pid);
      save(); return okj({ connected: false });
    }
    return fail(400, 'Unbekannte Aktion');
  }
  if (name === 'sync-3k' && body?.visits) return { ok: true, status: 200, json: { visits: { none: 'throws' } } };
  if (name === 'sync-3k') return { ok: true, status: 200, json: { skipped: 'kürzlich abgeglichen' } };
  if (name === 'threek-resolve') {
    const m = String(body.url ?? '').match(/events\/(\d+)\/event\/(\d+)\/participants?\/(\d+)/);
    if (!m) return fail(400, 'Das sieht nicht wie ein 3K-Link aus.');
    return { ok: true, status: 200, json: { backend: 'backend5.3k-darts.com/2k-backend5', org: +m[1], event: +m[2], participant: +m[3], team: 'DC Alpakas Hille 3', league: 'MKL B Liga 2027', members: 7, matches: 14 } };
  }
  if (name === 'device-register') {
    if (!isAdmin()) return fail(403, 'Nur Admins können Vereinsgeräte einrichten');
    const uid = 'd-' + crypto.randomUUID();
    DB.devices.push({ id: uid, name: body.name, auth_user: uid }); save();
    return tok(uid);
  }
  return fail(404, 'unbekannt');
}
