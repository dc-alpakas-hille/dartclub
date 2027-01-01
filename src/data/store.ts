/**
 * Zentraler Zustand der App.
 * - Lädt alles Nötige aus Supabase und hält eine Kopie in IndexedDB (Start ohne Netz).
 * - Änderungen werden sofort lokal angewandt und über eine Warteschlange (Outbox) an den
 *   Server geschickt. Ohne Netz bleiben sie gespeichert und gehen später raus.
 * - Realtime hält Zusagen, Turnierergebnisse usw. zwischen Geräten aktuell.
 */
import { del, get, set } from 'idb-keyval';
import { upgradeGame, summarize, winnerOf, legsOf } from '../domain/engine';
import type { TourCfg, Tournament, TourResult } from '../domain/tournament';
import type { Appearance, RuleCtx } from '../domain/rules';
import { botName, isBot } from '../domain/bot';
import { spotsOf } from '../domain/board';
import type { Game, GameType, Summary, X01Summary, XY } from '../domain/types';
import { debounce, today, uuid, ymd } from '../lib/util';
import { syncRecog } from './recog';
import { invoke, sb } from './supabase';
import { backoff, classify } from '../lib/net';

export type Kind = 'liga' | 'mitglied' | 'gast';
export interface Player { id: string; name: string; kind: Kind; isAdmin: boolean; mustChange: boolean; guestDay: string | null; archived: boolean; teams: string[]; captainOf: string[]; /** blendet Trainings- bzw. Autodarts-Spiele für andere aus */ hideTraining?: boolean; hideAd?: boolean; /** eigener Spieler dieses Mitglieds (nicht im Verein, nur für das Mitglied sichtbar) */ owner?: string | null; /** Werte aus Spielen mit eigenen Spielern zählen in der normalen Statistik */ countPrivate?: boolean }
export interface Team { id: string; name: string; league: string; need: number; sort: number; threek_event?: number | null; threek_org?: number | null; threek_participant?: number | null; threek_backend?: string | null; archived?: boolean }
/** Frühere 3K-Saison einer Mannschaft (für das Archiv unter Ligen) */
export interface Season { event_id: number; team_id: string | null; label: string; archived_at?: string }
/** Vereinstermin für alle (Jahreshauptversammlung, Feier …) */
export interface ClubEvent { id: string; title: string; startsAt: string; endsAt: string | null; location: string | null; details: string | null; rsvp: boolean }
export interface Match { id: string; teamId: string; startsAt: string; home: boolean; opponent: string; venue: string | null; address: string | null; competition: string }
export interface GameRow { id: string; type: GameType; date: string; source: 'training' | 'tournament'; tournamentId: string | null; complete: boolean; inStats: boolean; /** Spiel mit eigenen Spielern */ priv?: boolean; pl: Record<string, { summary: Summary; won: boolean }> }
/** X01-Spiel aus Autodarts (vom Spieler selbst verbunden) */
export interface AdGame { id: string; playerId: string; date: string; baseScore: number | null; opponent: string | null; kind: string | null; won: boolean | null; legs: string | null; summary: AdSide; opp: AdSide | null }
/** Werte einer Seite in einem Autodarts-Spiel; Leg-Liste nur, wenn Autodarts sie liefert */
export type AdSide = X01Summary & { legs?: LigaSide['legs'] };
export interface LigaRow { id: string; playerId: string; teamId: string | null; date: string; summary: Summary; label?: string | null; /** Einzel an diesem Spieltag */ games: number }
/** Eine Aufnahme aus 3K/Autodarts: Punkte, Darts, überworfen, Felder der einzelnen Darts (z. B. T20, D16, 25, Bull, –) */
export interface ExtVisit { p: number; n: number; b?: 1; t?: string[] }
/** Aufnahmen je Leg eines Spiels: s = eigene Seite, o = Gegner (leeres Objekt: Quelle liefert keine) */
export interface ExtVisits { s?: ExtVisit[][]; o?: ExtVisit[][]; pending?: 1; none?: 'rows' | 'throws' }
/** Werte einer Seite in einem einzelnen 3K-Spiel (Einzel oder Doppel) */
export type LigaSide = X01Summary & { legs: { d: number; s: number; w: boolean; co: number | null }[] };
/** Einzelnes Einzel oder Doppel aus 3K */
export interface LigaGame { id: string; eventId: number; matchId?: number | null; teamId: string | null; date: string; kind: 'einzel' | 'doppel'; players: string[]; names: string; opponent: string; label: string | null; s: LigaSide; opp: LigaSide | null }
/** Spieltag aus 3K: res = [wir, Gegner], nur wenn gespielt und 3K einen Endstand liefert */
export interface Fixture { id: number; nr: number | null; r: string | null; d: string | null; e?: string | null; done: boolean; home: boolean; opp: string; res: [number, number] | null }
export interface Snapshot { fixtures?: Fixture[]; statistics?: { cols: string[]; rows: unknown[][] }; performance?: { t: string; n: string; min: number; max: number; e: [string, number, number][] }[]; meta?: { team: string; avg: number | null; org: number }; fetchedAt?: string }
/** Laufendes Spiel eines Geräts (Live-Ansicht) */
export interface LiveGame { id: string; tournamentId: string | null; matchKey: string | null; g: Game; updatedAt: string }
export interface Who { player: string | null; admin: boolean; device: string | null }
export type Rsvp = 'y' | 'm' | 'n';

export interface State {
  who: Who | null;
  teams: Team[]; allTeams: Team[]; seasons: Season[]; players: Player[]; matches: Match[];
  rsvps: Record<string, Rsvp>;                       // Schlüssel: matchId|playerId
  lineup: Record<string, true>;                     // aufgestellt, Schlüssel: matchId|playerId
  events?: ClubEvent[]; eventRsvps?: Record<string, Rsvp>;   // Vereinstermine, Schlüssel: eventId|playerId
  games: GameRow[]; liga: LigaRow[];
  ligaGames?: LigaGame[];                           // einzelne Einzel/Doppel aus 3K
  ad?: AdGame[];                                    // X01-Spiele aus Autodarts
  tournaments: Tournament[]; results: Record<string, Record<string, TourResult>>;
  snapshots: Record<string, Snapshot>;              // Schlüssel: Event-ID
  sync: Record<string, any> | null;
  cur: Game | null;
  live: LiveGame[];                                 // laufende Spiele aller Geräte
  liveErr?: string | null;                          // letzter Fehler beim Senden des eigenen Live-Stands
  online: boolean; pending: number; loadedAt: string | null;
  failed?: number;                                  // Änderungen, die der Server abgelehnt hat (bleiben auf dem Gerät)
  authErr?: boolean;                                // Anmeldung abgelaufen, Änderungen warten
}

export const S: State = {
  who: null, teams: [], allTeams: [], seasons: [], players: [], matches: [], rsvps: {}, lineup: {}, games: [], liga: [],
  tournaments: [], results: {}, snapshots: {}, sync: null, cur: null, live: [], online: navigator.onLine, pending: 0, loadedAt: null,
};

// ------------------------------------------------------------------ Benachrichtigung
const listeners = new Set<() => void>();
export const subscribe = (f: () => void) => { listeners.add(f); return () => listeners.delete(f); };
/** Zustand sofort in den Gerätespeicher schreiben (z. B. bevor das Tablet in den Ruhezustand geht) */
export function saveNow() {
  const { cur, online, pending, failed, authErr, ...rest } = S; void online; void pending; void failed; void authErr;
  set('state', rest).catch(() => {});
  set('cur', cur).catch(() => {});
}
const persist = debounce(saveNow, 400);
/** Änderung melden: erst speichern, dann anzeigen. Ein Fehler in der Anzeige darf das Speichern nie verhindern. */
export function emit() {
  persist();
  try { liveTick(); } catch (e) { console.error(e); }
  listeners.forEach(f => { try { f(); } catch (e) { console.error(e); } });
}
// Laufendes Spiel nicht verlieren, wenn das Tablet gesperrt oder die App geschlossen wird
addEventListener('pagehide', saveNow);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveNow(); });

export let toastHook: (msg: string) => void = () => {};
export const setToastHook = (f: (m: string) => void) => { toastHook = f; };

// ------------------------------------------------------------------ Hilfen
export const me = () => (S.who?.player ? S.players.find(p => p.id === S.who!.player) ?? null : null);
export const isAdmin = () => !!S.who?.admin;
export const isDevice = () => !!S.who?.device;
/** Kapitän dieser Mannschaft (oder Admin): darf für andere zusagen und aufstellen */
export const canManage = (teamId: string) => isAdmin() || !!me()?.captainOf?.includes(teamId);
export const player = (id: string | null | undefined) => S.players.find(p => p.id === id);
export const pname = (id: string | null | undefined) => (isBot(id) ? botName(id!) : player(id)?.name ?? '?');
export const active = () => S.players.filter(p => !p.archived && !p.owner && (p.kind !== 'gast' || p.guestDay === today()));
/** Eigene Spieler des angemeldeten Mitglieds (von außerhalb des Vereins); stehen bewusst nicht in active() */
export const ownPlayers = () => (S.who?.player ? S.players.filter(p => p.owner === S.who!.player && !p.archived) : []);
export const team = (id: string) => S.teams.find(t => t.id === id);

// ------------------------------------------------------------------ Warteschlange
type Op = { id: string; tries?: number } & (
  | { kind: 'rpc'; fn: string; args: Record<string, unknown> }
  | { kind: 'upsert'; table: string; row: Record<string, unknown>; onConflict?: string }
  | { kind: 'update'; table: string; match: Record<string, unknown>; values: Record<string, unknown> }
  | { kind: 'delete'; table: string; match: Record<string, unknown> });
type NewOp = Op extends infer O ? (O extends Op ? Omit<O, 'id' | 'tries'> : never) : never;
/** Vom Server abgelehnte Änderung: bleibt auf dem Gerät, damit nichts verloren geht */
type Failed = { op: Op; error: string; at: string };

let outbox: Op[] = [];
let failed: Failed[] = [];
let flushing = false;
let fails = 0;                                      // Fehlversuche in Folge (für die Wartezeit)
let retryTimer: ReturnType<typeof setTimeout> | null = null;
const saveOutbox = () => set('outbox', outbox).catch(() => {});
const saveFailed = () => set('failed', failed).catch(() => {});
/** Server gestört: so oft versuchen, danach beiseitelegen, damit der Rest nicht ewig wartet */
const MAX_SERVER_TRIES = 8;

async function exec(op: Op): Promise<{ error: { code?: string; message: string } | null; status?: number }> {
  switch (op.kind) {
    case 'rpc': return await sb.rpc(op.fn, op.args);
    case 'upsert': return await sb.from(op.table).upsert(op.row, { onConflict: op.onConflict });
    case 'update': return await sb.from(op.table).update(op.values).match(op.match);
    case 'delete': return await sb.from(op.table).delete().match(op.match);
  }
}

function retryLater() {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { retryTimer = null; void flush(); }, backoff(++fails));
}

function park(op: Op, error: string) {
  failed = [...failed, { op, error, at: new Date().toISOString() }].slice(-200);
  S.failed = failed.length; saveFailed();
  toastHook('Konnte nicht gespeichert werden: ' + error + ' (bleibt auf dem Gerät, siehe Konto)');
}

/**
 * Warteschlange abarbeiten. Nichts geht verloren:
 * - kein Netz, Zeitüberschreitung, Server gestört → später nochmal (wachsende Pausen)
 * - Anmeldung abgelaufen → erneuern und nochmal
 * - Server lehnt ab → beiseitelegen (Konto → „Nochmal senden“)
 */
export async function flush() {
  if (flushing || !S.who) return;
  flushing = true;
  try {
    while (outbox.length) {
      if (!navigator.onLine) break;
      const op = outbox[0];
      const { error, status } = await exec(op);
      if (error) {
        const kind = classify(status, error);
        if (kind === 'auth') {
          const { error: re } = await sb.auth.refreshSession?.() ?? { error: null };
          if (re && !S.authErr && classify((re as any).status, re as any) !== 'retry') { S.authErr = true; emit(); }
          retryLater(); break;
        }
        if (kind === 'retry' && (!status || (op.tries = (op.tries ?? 0) + 1) < MAX_SERVER_TRIES)) { saveOutbox(); retryLater(); break; }
        park(op, error.message);
      }
      fails = 0;
      if (S.authErr) S.authErr = false;
      outbox.shift();
      if (op.kind === 'rpc' && op.fn === 'save_game') spotsV++;
      S.pending = outbox.length; saveOutbox(); emit();
    }
  } catch (e) {
    console.error(e); retryLater();
  } finally { flushing = false; }
}

/** Abgelehnte Änderungen nochmal versuchen (Konto) */
export function retryFailed() {
  if (!failed.length) return;
  outbox.push(...failed.map(f => ({ ...f.op, tries: 0 })));
  failed = []; S.failed = 0; S.pending = outbox.length;
  saveFailed(); saveOutbox(); emit(); void flush();
}

// Sicherheitsnetz: regelmäßig nachsehen, ob noch etwas wartet
setInterval(() => { if (outbox.length && !flushing && !retryTimer) void flush(); }, 30_000);

function queue(op: NewOp) {
  outbox.push({ ...op, id: uuid() } as Op);
  S.pending = outbox.length;
  saveOutbox(); emit(); void flush();
}

/** Für Aktionen, die eine sofortige Antwort brauchen (Admin, PIN) */
async function online<T = unknown>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  if (!navigator.onLine) throw new Error('Keine Internetverbindung. Bitte später nochmal versuchen.');
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data as T;
}

// ------------------------------------------------------------------ Laden
async function all<T>(make: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await make(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

const localDate = (iso: string) => ymd(new Date(iso));

async function loadPlayers() {
  const [players, members] = await Promise.all([
    all<any>((a, b) => sb.from('players').select('id,name,kind,is_admin,pin_must_change,guest_day,archived,hide_training,hide_autodarts,owner,count_private').order('name').range(a, b)),
    all<any>((a, b) => sb.from('team_members').select('team_id,player_id,captain').range(a, b)),
  ]);
  const hid = () => S.players.filter(p => p.hideTraining || p.hideAd || p.countPrivate).map(p => `${p.id}${+!!p.hideTraining}${+!!p.hideAd}${+!!p.countPrivate}`).join();
  const before = hid();
  S.players = players.map(p => ({
    id: p.id, name: p.name, kind: p.kind, isAdmin: p.is_admin, mustChange: p.pin_must_change, guestDay: p.guest_day,
    archived: p.archived, teams: members.filter(m => m.player_id === p.id).map(m => m.team_id),
    captainOf: members.filter(m => m.player_id === p.id && m.captain).map(m => m.team_id),
    hideTraining: !!p.hide_training, hideAd: !!p.hide_autodarts, owner: p.owner ?? null, countPrivate: !!p.count_private,
  }));
  // Jemand hat Spiele aus- oder eingeblendet: Der Server liefert jetzt andere Spiele
  if (hid() !== before) refresh('games');
}
async function loadMatches() {
  const since = new Date(Date.now() - 400 * 864e5).toISOString();   // ganze Saison, für den Regel-Check
  const [matches, rsvps, lineups] = await Promise.all([
    all<any>((a, b) => sb.from('matches').select('*').gte('starts_at', since).order('starts_at').range(a, b)),
    all<any>((a, b) => sb.from('rsvps').select('match_id,player_id,status').range(a, b)),
    all<any>((a, b) => sb.from('lineups').select('match_id,player_id').range(a, b)).catch(() => []),
  ]);
  S.matches = matches.map(m => ({ id: m.id, teamId: m.team_id, startsAt: m.starts_at, home: m.home, opponent: m.opponent, venue: m.venue, address: m.address, competition: m.competition }));
  S.rsvps = Object.fromEntries(rsvps.map(r => [r.match_id + '|' + r.player_id, r.status]));
  S.lineup = Object.fromEntries(lineups.map(r => [r.match_id + '|' + r.player_id, true]));
  const [evs, ers] = await Promise.all([
    all<any>((a, b) => sb.from('club_events').select('*').gte('starts_at', since).order('starts_at').range(a, b)).catch(() => []),
    all<any>((a, b) => sb.from('event_rsvps').select('event_id,player_id,status').range(a, b)).catch(() => []),
  ]);
  S.events = evs.map(e => ({ id: e.id, title: e.title, startsAt: e.starts_at, endsAt: e.ends_at, location: e.location, details: e.details, rsvp: e.rsvp }));
  S.eventRsvps = Object.fromEntries(ers.map(r => [r.event_id + '|' + r.player_id, r.status]));
}
async function loadGames() {
  spotsV++;
  const rows = await all<any>((a, b) => sb.from('games')
    .select('id,type,started_at,source,tournament_id,complete,in_stats,private,game_players(player_id,won,summary)').order('started_at').range(a, b));
  const fresh: GameRow[] = rows.map(g => ({
    id: g.id, type: g.type, date: localDate(g.started_at), source: g.source, tournamentId: g.tournament_id, complete: g.complete, inStats: g.in_stats !== false, priv: !!g.private,
    pl: Object.fromEntries(g.game_players.map((x: any) => [x.player_id, { summary: x.summary, won: x.won }])),
  }));
  // Lokal gespeicherte, noch nicht hochgeladene Spiele behalten
  const known = new Set(fresh.map(g => g.id));
  S.games = [...fresh, ...S.games.filter(g => !known.has(g.id) && outbox.some(o => o.kind === 'rpc' && (o.args.p as any)?.id === g.id))];
  const liga = await all<any>((a, b) => sb.from('liga_stats').select('*').range(a, b));
  S.liga = liga.map(l => ({ id: l.id, playerId: l.player_id, teamId: l.team_id, date: l.played_on, summary: l.summary, label: l.label, games: l.games ?? 1 }));
  // einzelne Spiele: Tabelle kommt mit dem Update; solange sie fehlt, bleibt die Liste leer
  try {
    const lg = await all<any>((a, b) => sb.from('liga_games').select('id,event_id,match_id,team_id,played_on,kind,players,names,opponent,label,summary,opp').order('played_on').range(a, b));
    S.ligaGames = lg.map(g => ({ id: g.id, eventId: g.event_id, matchId: g.match_id, teamId: g.team_id, date: g.played_on, kind: g.kind, players: g.players ?? [], names: g.names, opponent: g.opponent, label: g.label, s: g.summary, opp: g.opp }));
  } catch { S.ligaGames ??= []; }
  // Autodarts: Tabelle kommt mit dem Update; solange sie fehlt, bleibt die Liste leer
  try {
    const ad = await all<any>((a, b) => sb.from('autodarts_games').select('id,player_id,played_on,base_score,opponent,kind,won,legs,summary,opp').order('played_at').range(a, b));
    visitCache.clear();   // nach einem Abgleich können Aufnahmen dazugekommen sein
    S.ad = ad.map(g => ({ id: g.id, playerId: g.player_id, date: g.played_on, baseScore: g.base_score, opponent: g.opponent, kind: g.kind, won: g.won, legs: g.legs, summary: g.summary, opp: g.opp ?? null }));
  } catch { S.ad ??= []; }
}
async function loadTournaments() {
  const [ts, rs] = await Promise.all([
    all<any>((a, b) => sb.from('tournaments').select('*').eq('deleted', false).order('played_on', { ascending: false }).range(a, b)),
    all<any>((a, b) => sb.from('tournament_results').select('*').range(a, b)),
  ]);
  S.tournaments = ts.map(t => ({ id: t.id, name: t.name, date: t.played_on, cfg: t.config, entrants: t.entrants ?? [], createdBy: t.created_by, status: t.status ?? 'running', kind: t.kind ?? null }));
  S.results = {};
  for (const r of rs) (S.results[r.tournament_id] ??= {})[r.match_key] = { key: r.match_key, la: r.la, lb: r.lb, board: r.board, pa: r.pa, pb: r.pb, gameId: r.game_id };
}
async function loadTeams() {
  const { data, error } = await sb.from('teams').select('id,name,league,need,sort,threek_event,threek_org,threek_participant,threek_backend,archived').order('sort');
  if (error) throw new Error(error.message);
  S.allTeams = data ?? [];
  S.teams = S.allTeams.filter(t => !t.archived);
  const { data: ss } = await sb.from('league_seasons').select('event_id,team_id,label,archived_at').order('archived_at', { ascending: false });
  S.seasons = ss ?? [];
}
async function loadLive() {
  const { data } = await sb.from('live_games').select('id,tournament_id,match_key,state,updated_at').order('started_at');
  const fresh = Date.now() - 3 * 3600e3;   // Spiele ohne Aufnahme seit 3 Stunden gelten als verlassen
  // Nur Turnierspiele sind live (ältere App-Stände haben noch Trainingsspiele gesendet)
  S.live = (data ?? []).filter(r => r.tournament_id && Date.parse(r.updated_at) > fresh)
    .map(r => ({ id: r.id, tournamentId: r.tournament_id, matchKey: r.match_key, g: r.state as Game, updatedAt: r.updated_at }));
}

// ------------------------------------------------------------------ Eigenes Spiel live veröffentlichen
let liveSig = '', liveId: string | null = null, liveTimer: ReturnType<typeof setTimeout> | null = null;
/** Nach jeder Änderung am laufenden Spiel (kurz entprellt) den Stand senden; Spiel zu Ende → Live-Eintrag löschen */
function liveTick() {
  // Nur Turnierspiele (auch Doppel/Spaßturnier) sind live, Trainingsspiele bleiben privat
  const g = S.cur && S.cur.tournament && S.who ? S.cur : null;
  const lv = g?.visits.at(-1);
  const sig = g ? `${g.id}|${g.visits.length}|${lv?.seq}|${lv?.score}|${lv?.playerId}|${g.visits.reduce((n, v) => n + v.score, 0)}|${g.buf?.join(',') ?? ''}` : '';
  if (sig === liveSig) return;
  liveSig = sig;
  if (liveTimer) clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    if (!navigator.onLine) return;
    const prev = liveId;
    // Achtung: supabase-js schickt eine Anfrage erst ab, wenn ihr Ergebnis abgeholt wird (then)
    const fire = (q: PromiseLike<{ error: unknown }>) => q.then(r => { S.liveErr = r.error ? String((r.error as any).message ?? r.error) : null; }, e => { S.liveErr = String(e); });
    if (prev && prev !== g?.id) fire(sb.rpc('live_end', { p_id: prev }));
    liveId = g?.id ?? null;
    if (!g) return;
    const state = { id: g.id, type: g.type, cfg: g.cfg, pids: g.pids, names: g.names, visits: g.visits, buf: g.buf ?? [], startedAt: g.startedAt, inputMode: g.inputMode, tournament: g.tournament, stats: g.stats };
    fire(sb.rpc('live_put', { p: { id: g.id, tournament_id: g.tournament?.id ?? '', match_key: g.tournament?.matchKey ?? null, type: g.type, state, started_at: g.startedAt } }));
  }, 350);
}

async function loadSnapshots() {
  const rows = await all<any>((a, b) => sb.from('league_snapshots').select('event_id,kind,data,fetched_at').range(a, b));
  const out: Record<string, Snapshot> = {};
  for (const r of rows) { const s = (out[r.event_id] ??= {}); (s as any)[r.kind] = r.data; if (r.kind === 'statistics') s.fetchedAt = r.fetched_at; }
  S.snapshots = out;
  const { data } = await sb.rpc('sync_status');
  S.sync = (data as Record<string, any>) ?? null;
}

const loaders: Record<string, () => Promise<void>> = {
  live: loadLive, players: loadPlayers, matches: loadMatches, games: loadGames, tournaments: loadTournaments, teams: loadTeams, snapshots: loadSnapshots,
  recog: () => syncRecog().catch(() => {}),
};
/**
 * Noch nicht hochgeladene eigene Änderungen nach dem Laden wieder anwenden. Sonst würde z. B. ein gerade
 * beendetes Turnierspiel kurz aus dem Turnierbaum verschwinden, wenn ein anderes Board ein Ergebnis meldet,
 * bevor das eigene hochgeladen ist.
 */
function reapplyPending() {
  for (const o of outbox) {
    if (o.kind === 'rpc') {
      const a = o.args as any;
      if (o.fn === 'save_game' && a.p?.result && a.p.tournament_id) {
        const r = (S.results[a.p.tournament_id] ??= {}), k = a.p.match_key, cur = r[k];
        if (!cur || cur.la == null) r[k] = { key: k, ...a.p.result, board: cur?.board ?? null, gameId: a.p.id };
      } else if (o.fn === 'own_player_save') {
        const p = player(a.p_id);
        if (p) p.name = a.p_name;
        else S.players.push({ id: a.p_id, name: a.p_name, kind: 'gast', isAdmin: false, mustChange: false, guestDay: today(), archived: false, teams: [], captainOf: [], owner: S.who?.player ?? null });
      } else if (o.fn === 'set_rsvp') {
        const k = a.p_match + '|' + a.p_player; if (a.p_status) S.rsvps[k] = a.p_status; else delete S.rsvps[k];
      } else if (o.fn === 'set_lineup') {
        const k = a.p_match + '|' + a.p_player; if (a.p_on) S.lineup[k] = true; else delete S.lineup[k];
      } else if (o.fn === 'tour_add_entrant') {
        const t = S.tournaments.find(x => x.id === a.p_tour);
        if (t && !t.entrants.includes(a.p_player)) {
          t.entrants = [...t.entrants, a.p_player];
          t.cfg = { ...t.cfg, pk: true, ...(a.p_partner ? { pairs: { ...t.cfg.pairs, [a.p_player]: a.p_partner } } : {}) };
        }
      } else if (o.fn === 'tour_register') {
        const t = S.tournaments.find(x => x.id === a.p_tour);
        if (t) t.entrants = a.p_on ? (t.entrants.includes(a.p_player) ? t.entrants : [...t.entrants, a.p_player]) : t.entrants.filter(x => x !== a.p_player);
      }
    } else if (o.kind === 'upsert' && o.table === 'tournament_results') {
      const r = o.row as any, xs = (S.results[r.tournament_id] ??= {});
      xs[r.match_key] = { ...(xs[r.match_key] ?? { key: r.match_key, la: null, lb: null, board: null }), ...('la' in r ? { la: r.la, lb: r.lb } : {}), board: r.board, pa: r.pa, pb: r.pb };
    } else if (o.kind === 'update' && o.table === 'tournaments' && (o.values as any).deleted) {
      S.tournaments = S.tournaments.filter(t => t.id !== o.match.id);
    } else if (o.kind === 'upsert' && o.table === 'tournaments' && !S.tournaments.some(t => t.id === o.row.id)) {
      const r = o.row as any;
      S.tournaments.unshift({ id: r.id, name: r.name, date: r.played_on, cfg: r.config, entrants: r.entrants ?? [], createdBy: r.created_by, status: 'running', kind: null } as Tournament);
    }
  }
}

const pendingRefresh = new Set<string>();
const doRefresh = debounce(async () => {
  const parts = [...pendingRefresh]; pendingRefresh.clear();
  try { await Promise.all(parts.map(p => loaders[p]())); reapplyPending(); emit(); } catch { /* nächster Versuch beim nächsten Ereignis */ }
}, 700);
export const refresh = (part: keyof typeof loaders) => { pendingRefresh.add(part); doRefresh(); };

export async function loadAll() {
  await Promise.all([loadTeams(), loadPlayers(), loadMatches(), loadGames(), loadTournaments(), loadSnapshots().catch(() => {}), loadLive().catch(() => {}), syncRecog().catch(() => {})]);
  S.loadedAt = new Date().toISOString();
  reapplyPending();
  emit();
}

/** Zustand aus dem Gerätespeicher holen (für Start ohne Netz) */
export async function restore() {
  try {
    const [st, cur, ob, fl] = await Promise.all([get('state'), get('cur'), get('outbox'), get('failed')]);
    if (st) Object.assign(S, st);
    if (cur) S.cur = upgradeGame(cur);
    if (ob) { outbox = ob; S.pending = outbox.length; }
    if (fl) { failed = fl; S.failed = failed.length; }
  } catch { /* Gerätespeicher nicht verfügbar */ }
}
export async function clearLocal() { outbox = []; await Promise.all([del('state'), del('cur'), del('outbox')]); }

let channel: ReturnType<typeof sb.channel> | null = null;
export function realtime() {
  if (channel) return;
  const map: [string, keyof typeof loaders][] = [
    ['rsvps', 'matches'], ['lineups', 'matches'], ['matches', 'matches'], ['club_events', 'matches'], ['event_rsvps', 'matches'], ['players', 'players'], ['team_members', 'players'],
    ['tournaments', 'tournaments'], ['tournament_results', 'tournaments'], ['game_players', 'games'], ['live_games', 'live'],
  ];
  channel = sb.channel('club');
  for (const [table, part] of map)
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => refresh(part));
  // Nach einem Verbindungsabbruch neu verbunden: Was in der Zwischenzeit passiert ist, kam nicht an → alles nachladen
  let was = false;
  channel.subscribe((st: string) => { if (st === 'SUBSCRIBED') { if (was) resync(); was = true; } });
}

/** Alles nachladen, z. B. nach einem WLAN-Aussetzer (Ergebnisse anderer Boards) */
export function resync() {
  if (!S.who || !navigator.onLine) return;
  for (const p of Object.keys(loaders) as (keyof typeof loaders)[]) refresh(p);
}

addEventListener('online', () => { S.online = true; emit(); fails = 0; void flush(); resync(); });
addEventListener('offline', () => { S.online = false; emit(); });
// Tablet war im Ruhezustand: hochladen und nachladen
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  void flush();
  if (hiddenAt && Date.now() - hiddenAt > 30_000) resync();
});

// ------------------------------------------------------------------ Aktionen
export function setRsvp(matchId: string, pid: string, status: Rsvp | null) {
  const k = matchId + '|' + pid;
  if (status) S.rsvps[k] = status; else delete S.rsvps[k];
  queue({ kind: 'rpc', fn: 'set_rsvp', args: { p_match: matchId, p_player: pid, p_status: status } });
}
/** Zusage vom Vereinsgerät mit PIN: braucht Netz, Antwort 'ok' oder 'pin' */
export async function setRsvpWithPin(matchId: string, pid: string, status: Rsvp | null, pin: string) {
  const r = await online(sb.rpc('set_rsvp', { p_match: matchId, p_player: pid, p_status: status, p_pin: pin }));
  if (r === 'ok') { const k = matchId + '|' + pid; if (status) S.rsvps[k] = status; else delete S.rsvps[k]; emit(); }
  return r as 'ok' | 'pin';
}
export function setLineup(matchId: string, pid: string, on: boolean) {
  const k = matchId + '|' + pid;
  if (on) S.lineup[k] = true; else delete S.lineup[k];
  queue({ kind: 'rpc', fn: 'set_lineup', args: { p_match: matchId, p_player: pid, p_on: on } });
}
export async function setCaptain(pid: string, teamId: string, on: boolean) {
  await online(sb.rpc('set_captain', { p_team: teamId, p_player: pid, p_on: on }));
  await loadPlayers(); emit();
}
/** Geheimer Vereins-Token für das Kalender-Abo; renew (nur Admins) macht alte Abo-Adressen ungültig */
export const calendarToken = (renew = false) => online<string>(sb.rpc('calendar_token', { p_renew: renew }));
export const verifyPin = (pid: string, pin: string) => online<boolean>(sb.rpc('verify_pin', { p_player: pid, p_pin: pin }));
export const setPin = async (pin: string) => { await online(sb.rpc('set_pin', { p_new: pin })); const m = me(); if (m) m.mustChange = false; emit(); };
/** Eigene Trainings- und Autodarts-Spiele für andere aus- oder einblenden (der Server liefert sie dann nur noch mir) */
export async function setPrivacy(hideTraining: boolean, hideAd: boolean) {
  await online(sb.rpc('set_privacy', { p_training: hideTraining, p_autodarts: hideAd }));
  const m = me(); if (m) { m.hideTraining = hideTraining; m.hideAd = hideAd; }
  emit();
}
/** Zählt ein App-Spiel in Vereinslisten (Rangliste, Setzliste)? Ausgeblendetes Training auf keinem Gerät, damit alle dieselbe Liste sehen */
export const inClubLists = (pid: string, g: GameRow) => inNormalStats(pid, g) && (g.source === 'tournament' || !player(pid)?.hideTraining);
/** Spiele mit eigenen Spielern zählen in der normalen Statistik nur, wenn der Vereinsspieler das eingeschaltet hat */
export const inNormalStats = (pid: string, g: GameRow) => !g.priv || !!player(pid)?.countPrivate;
/** Eigene Werte aus Spielen mit eigenen Spielern in die normale Statistik übernehmen (gilt auch für alle bisherigen Spiele) */
export async function setCountPrivate(on: boolean) {
  await online(sb.rpc('set_count_private', { p_on: on }));
  const m = me(); if (m) m.countPrivate = on;
  emit();
}
/** Eigenen Spieler anlegen (dauerhaft, anders als ein Tagesgast) */
export function createOwnPlayer(name: string): string {
  const id = uuid();
  S.players.push({ id, name, kind: 'gast', isAdmin: false, mustChange: false, guestDay: today(), archived: false, teams: [], captainOf: [], owner: S.who!.player });
  queue({ kind: 'rpc', fn: 'own_player_save', args: { p_id: id, p_name: name } });
  return id;
}
export function renameOwnPlayer(pid: string, name: string) {
  const p = player(pid); if (p) p.name = name;
  queue({ kind: 'rpc', fn: 'own_player_save', args: { p_id: pid, p_name: name } });
}
/** Eigenen Spieler mit seinen Werten endgültig löschen */
export async function deleteOwnPlayer(pid: string) {
  await online(sb.rpc('own_player_delete', { p_id: pid }));
  S.players = S.players.filter(p => p.id !== pid);
  for (const g of S.games) delete g.pl[pid];
  S.games = S.games.filter(g => Object.keys(g.pl).length);
  emit();
}
export const resetPin = (pid: string) => online(sb.rpc('reset_pin', { p_player: pid }));

export function createGuest(name: string): string {
  const id = uuid();
  S.players.push({ id, name, kind: 'gast', isAdmin: false, mustChange: false, guestDay: today(), archived: false, teams: [], captainOf: [] });
  queue({ kind: 'rpc', fn: 'create_player', args: { p_id: id, p_name: name, p_kind: 'gast', p_teams: [] } });
  return id;
}
export async function createPlayer(name: string, kind: Kind, teams: string[]) {
  await online(sb.rpc('create_player', { p_id: uuid(), p_name: name, p_kind: kind, p_teams: teams }));
  await loadPlayers(); emit();
}
export async function convertGuest(pid: string) { await online(sb.rpc('convert_guest', { p_player: pid })); await loadPlayers(); emit(); }
export function setMember(pid: string, teamId: string, on: boolean) {
  const p = player(pid)!;
  p.teams = on ? [...new Set([...p.teams, teamId])] : p.teams.filter(t => t !== teamId);
  const kind: Kind = p.teams.length ? 'liga' : 'mitglied';
  if (p.kind !== kind) { p.kind = kind; queue({ kind: 'update', table: 'players', match: { id: pid }, values: { kind } }); }
  queue(on ? { kind: 'upsert', table: 'team_members', row: { team_id: teamId, player_id: pid } }
           : { kind: 'delete', table: 'team_members', match: { team_id: teamId, player_id: pid } });
}
export function updatePlayer(pid: string, values: { archived?: boolean; is_admin?: boolean; name?: string }) {
  const p = player(pid)!;
  if (values.archived !== undefined) p.archived = values.archived;
  if (values.is_admin !== undefined) p.isAdmin = values.is_admin;
  if (values.name !== undefined) p.name = values.name;
  queue({ kind: 'update', table: 'players', match: { id: pid }, values });
}

export function saveMatch(m: Match) {
  const i = S.matches.findIndex(x => x.id === m.id);
  if (i >= 0) S.matches[i] = m; else S.matches.push(m);
  S.matches.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  queue({ kind: 'upsert', table: 'matches', row: { id: m.id, team_id: m.teamId, starts_at: m.startsAt, home: m.home, opponent: m.opponent, venue: m.venue, address: m.address, competition: m.competition, updated_at: new Date().toISOString() } });
}
export async function saveEvent(e: ClubEvent) {
  await online(sb.rpc('event_save', { p: { id: e.id, title: e.title, starts_at: e.startsAt, ends_at: e.endsAt ?? '', location: e.location ?? '', details: e.details ?? '', rsvp: e.rsvp } }));
  const xs = (S.events ??= []), i = xs.findIndex(x => x.id === e.id);
  if (i >= 0) xs[i] = e; else xs.push(e);
  xs.sort((a, b) => a.startsAt.localeCompare(b.startsAt)); emit();
}
export async function deleteEvent(id: string) {
  await online(sb.rpc('event_delete', { p_id: id }));
  S.events = (S.events ?? []).filter(e => e.id !== id); emit();
}
export function setEventRsvp(eventId: string, pid: string, status: Rsvp | null) {
  const k = eventId + '|' + pid, r = (S.eventRsvps ??= {});
  if (status) r[k] = status; else delete r[k];
  queue({ kind: 'rpc', fn: 'event_rsvp', args: { p_event: eventId, p_player: pid, p_status: status } });
  emit();
}
export async function setEventRsvpWithPin(eventId: string, pid: string, status: Rsvp | null, pin: string) {
  const r = await online(sb.rpc('event_rsvp', { p_event: eventId, p_player: pid, p_status: status, p_pin: pin }));
  if (r === 'ok') { const k = eventId + '|' + pid, x = (S.eventRsvps ??= {}); if (status) x[k] = status; else delete x[k]; emit(); }
  return r as 'ok' | 'pin';
}
export function deleteMatch(id: string) {
  S.matches = S.matches.filter(m => m.id !== id);
  queue({ kind: 'delete', table: 'matches', match: { id } });
}

// ------------------------------------------------------------------ Spiele
export function setCur(g: Game | null) { S.cur = g; emit(); }

/** Spiel abschließen und speichern. complete=false: vorzeitig beendet. */
export function finishGame(g: Game, complete: boolean) {
  const sums = summarize(g), w = complete ? winnerOf(g) : null, win = isBot(w) ? null : w;
  // Computergegner werden nicht gespeichert: nur die Spieler und ihre Aufnahmen
  const pids = g.pids.filter(p => !isBot(p) && g.visits.some(v => v.playerId === p));
  if (!pids.length) return null;
  const allDarts = g.visits.every(v => v.darts), noDarts = g.visits.every(v => !v.darts);
  const payload: Record<string, unknown> = {
    id: g.id, type: g.type, cfg: g.cfg, source: g.tournament ? 'tournament' : 'training',
    tournament_id: g.tournament?.id ?? null, match_key: g.tournament?.matchKey ?? null, winner: win,
    started_at: g.startedAt, ended_at: new Date().toISOString(), complete, in_stats: g.stats !== false,
    input_mode: allDarts ? 'darts' : noDarts ? 'visit' : null, device: S.who?.device ?? null,
    players: pids.map(p => ({ player_id: p, seat: g.pids.indexOf(p), won: p === win, summary: sums[p] })),
    visits: g.visits.map((v, i) => ({ ...v, spots: spotsOf(g.reads?.[i]) })).filter(v => !isBot(v.playerId)).map(v => ({
      seq: v.seq, player_id: v.playerId, leg: v.leg, score: v.score, darts: v.darts ?? null, darts_thrown: v.dartsThrown,
      double_darts: v.doubleDarts, bust: v.bust, finish: v.finish, rest_before: v.restBefore ?? null, target: v.target ?? null, spots: v.spots ?? null,
    })),
  };
  if (g.tournament && complete && g.type === 'x01') {
    // Ergebnis gehört zu den Turnierplätzen (bei Ersatzspielern ≠ Spieler im Spiel)
    const L = legsOf(g), [pa, pb] = g.tournament.slots ?? g.pids, la = L[g.pids[0]].legs, lb = L[g.pids[1]].legs;
    payload.result = { pa, pb, la, lb };
    const r = (S.results[g.tournament.id] ??= {});
    r[g.tournament.matchKey] = { key: g.tournament.matchKey, pa, pb, la, lb, board: null, gameId: g.id };
  }
  S.games.push({
    id: g.id, type: g.type, date: today(), source: payload.source as GameRow['source'], tournamentId: g.tournament?.id ?? null, complete, inStats: g.stats !== false, priv: pids.some(p => !!player(p)?.owner),
    pl: Object.fromEntries(pids.map(p => [p, { summary: sums[p], won: p === win }])),
  });
  queue({ kind: 'rpc', fn: 'save_game', args: { p: payload } });
  return win;
}

// ------------------------------------------------------------------ Turniere
export function createTournament(t: Tournament) {
  S.tournaments.unshift(t);
  queue({ kind: 'upsert', table: 'tournaments', row: { id: t.id, name: t.name, played_on: t.date, config: t.cfg, entrants: t.entrants, created_by: S.who?.player ?? null } });
}
/** Für ein offenes Turnier an- oder abmelden (jeder für jeden, z. B. am Vereinstablet) */
export function tourRegister(id: string, pid: string, on: boolean) {
  const t = S.tournaments.find(x => x.id === id);
  if (t) t.entrants = on ? (t.entrants.includes(pid) ? t.entrants : [...t.entrants, pid]) : t.entrants.filter(x => x !== pid);
  queue({ kind: 'rpc', fn: 'tour_register', args: { p_tour: id, p_player: pid, p_on: on } });
  emit();
}
/** Laufendes Turnier: Teilnehmer (im Doppel mit Partner) hinten an die Setzliste anhängen. Ob es geht, prüft withEntrant vorher. */
export function tourAddEntrant(t: Tournament, pid: string, partner?: string) {
  t.entrants = [...t.entrants, pid];
  t.cfg = { ...t.cfg, pk: true, ...(partner ? { pairs: { ...t.cfg.pairs, [pid]: partner } } : {}) };
  queue({ kind: 'rpc', fn: 'tour_add_entrant', args: { p_tour: t.id, p_player: pid, p_partner: partner ?? null } });
  emit();
}
/** Format setzen, optional neu auslosen (entrants = Setzliste) und starten. Online, weil andere gleichzeitig anmelden. */
export async function tourConfigure(id: string, cfg: TourCfg, entrants: string[] | null, start: boolean) {
  await online(sb.rpc('tour_configure', { p_tour: id, p_cfg: cfg, p_entrants: entrants, p_start: start }));
  const t = S.tournaments.find(x => x.id === id);
  if (t) { t.cfg = cfg; if (entrants) t.entrants = entrants; if (start) t.status = 'running'; }
  if (entrants) S.results[id] = {};
  emit();
}
/** Ein gespeichertes Spiel komplett laden (Aufnahmen), z. B. für die ausführliche Auswertung */
export async function loadGameDetail(id: string): Promise<{ g: Game; minutes: number | null }> {
  const [gm, gp, vs] = await Promise.all([
    sb.from('games').select('id,type,cfg,started_at,ended_at,tournament_id,match_key').eq('id', id),
    sb.from('game_players').select('player_id,seat').eq('game_id', id),
    sb.from('visits').select('seq,player_id,leg,score,darts,darts_thrown,double_darts,bust,finish,rest_before,target,spots').eq('game_id', id).order('seq'),
  ]);
  const row = (gm.data ?? [])[0];
  if (gm.error || !row) throw new Error(gm.error?.message ?? 'Spiel nicht gefunden');
  const pids = [...(gp.data ?? [])].sort((a, b) => a.seat - b.seat).map(x => x.player_id);
  const g: Game = {
    id: row.id, type: row.type, cfg: row.cfg, pids, startedAt: row.started_at, inputMode: 'visit',
    visits: (vs.data ?? []).sort((a, b) => a.seq - b.seq).map(v => ({ seq: v.seq, playerId: v.player_id, leg: v.leg, score: v.score, darts: v.darts ?? undefined,
      dartsThrown: v.darts_thrown, doubleDarts: v.double_darts, bust: v.bust, finish: v.finish, restBefore: v.rest_before ?? undefined, target: v.target ?? undefined, spots: v.spots ?? undefined })),
  };
  const minutes = row.ended_at ? Math.max(1, Math.round((Date.parse(row.ended_at) - Date.parse(row.started_at)) / 60000)) : null;
  return { g, minutes };
}
/** Einstiche aus dem Board-Modus für die Heatmap, je Spieler erst beim Ansehen geladen. spotsV: Spiele haben sich geändert, neu holen */
export interface SpotRow { gameId: string; spots: (XY | null)[] }
let spotsV = 0;
const spotCache = new Map<string, { v: number; rows: SpotRow[] | null; err: boolean }>();
export function playerSpots(pid: string): { rows: SpotRow[] | null; err: boolean } {
  const key = `${S.who?.player ?? S.who?.device ?? ''}|${pid}`, c = spotCache.get(key) ?? { v: -1, rows: null, err: false };
  if (c.v !== spotsV) {
    const v = c.v = spotsV;
    spotCache.set(key, c);
    all<any>((a, b) => sb.from('visits').select('game_id,seq,spots').eq('player_id', pid).not('spots', 'is', null).order('game_id').order('seq').range(a, b))
      .then(rows => { if (c.v === v) { c.rows = rows.map(r => ({ gameId: r.game_id, spots: r.spots })); c.err = false; emit(); } },
        () => { if (c.v === v) { c.err = true; emit(); } });
  }
  // Noch nicht hochgeladene Spiele dieses Geräts gleich mitzeigen
  const have = new Set(c.rows?.map(r => r.gameId)), mine = outbox.flatMap(o => (o.kind === 'rpc' && o.fn === 'save_game' ? [o.args.p as any] : []))
    .filter(p => !have.has(p.id)).flatMap(p => p.visits.filter((v: any) => v.player_id === pid && v.spots).map((v: any) => ({ gameId: p.id, spots: v.spots })));
  return { rows: c.rows && mine.length ? [...c.rows, ...mine] : c.rows ?? (mine.length ? mine : null), err: c.err };
}
/** Admin: doppelten Spieler in einen anderen übernehmen (alle Daten wandern mit) */
export async function mergePlayers(from: string, into: string) {
  await online(sb.rpc('merge_players', { p_from: from, p_into: into }));
  await loadAll(); emit();
}
/** App-Spiel endgültig löschen: Admins, private Spiele nur, wer sie angelegt hat */
export async function deleteGame(id: string) {
  await online(sb.rpc('delete_game', { p_id: id }));
  S.games = S.games.filter(g => g.id !== id);   // Turnierergebnisse kommen per Realtime neu
  emit();
}
/** Laufendes Turnier: Teilnehmer zurückziehen (alle Spiele 0:x) bzw. Ersatzspieler eintragen */
export async function tourRoster(t: Tournament, withdrawn: string[], subs: Record<string, string>) {
  await online(sb.rpc('tour_roster', { p_tour: t.id, p_withdrawn: withdrawn, p_subs: subs }));
  t.cfg = { ...t.cfg, withdrawn, subs };
  emit();
}
/** Gruppen von Hand geändert (verschieben/tauschen) */
export async function tourGroups(t: Tournament, cfg: TourCfg) {
  await online(sb.rpc('tour_groups', { p_tour: t.id, p_fixed: cfg.fixed }));
  t.cfg = cfg;
  emit();
}
export function deleteTournament(id: string) {
  S.tournaments = S.tournaments.filter(t => t.id !== id);
  queue({ kind: 'update', table: 'tournaments', match: { id }, values: { deleted: true } });
}
export function setResult(tid: string, key: string, pa: string, pb: string, la: number, lb: number) {
  (S.results[tid] ??= {})[key] = { key, pa, pb, la, lb, board: null };
  queue({ kind: 'upsert', table: 'tournament_results', row: { tournament_id: tid, match_key: key, pa, pb, la, lb, board: null, updated_at: new Date().toISOString() }, onConflict: 'tournament_id,match_key' });
}
export function callBoard(tid: string, key: string, board: number, pa: string, pb: string) {
  const r = (S.results[tid] ??= {});
  r[key] = { ...(r[key] ?? { key, la: null, lb: null }), board, pa, pb };
  queue({ kind: 'upsert', table: 'tournament_results', row: { tournament_id: tid, match_key: key, board, pa, pb }, onConflict: 'tournament_id,match_key' });
}

// ------------------------------------------------------------------ 3K-Abgleich
// ------------------------------------------------------------------ Mannschaften & Saisons (Admin)
export interface Resolved { backend: string; org: number; event: number; participant: number; team: string; league: string | null; members: number; matches: number }
/** 3K-Link prüfen: Server, Kennungen, Mannschafts- und Liganame */
export async function resolve3k(url: string): Promise<Resolved> {
  const { data } = await sb.auth.getSession();
  const r = await invoke('threek-resolve', { url }, data.session?.access_token);
  if (!r.ok) throw new Error(r.json?.error || `Fehler ${r.status}`);
  return r.json;
}
export async function saveTeam(t: { id: string | null; name: string; league: string; need: number; r: Pick<Resolved, 'backend' | 'event' | 'participant' | 'org'> | null; oldLabel?: string }) {
  const id = await online<string>(sb.rpc('team_save', {
    p_id: t.id, p_name: t.name, p_league: t.league, p_need: t.need,
    p_backend: t.r?.backend ?? null, p_event: t.r?.event ?? null, p_participant: t.r?.participant ?? null, p_org: t.r?.org ?? null, p_old_label: t.oldLabel ?? null,
  }));
  await loadTeams(); emit();
  return id;
}
export async function archiveTeam(id: string, on: boolean) {
  await online(sb.rpc('team_archive', { p_id: id, p_on: on }));
  await loadTeams(); emit();
}

let syncing = false;
/** Läuft gerade ein 3K-Abgleich von diesem Gerät (z. B. der automatische beim App-Start)? */
export const syncBusy = () => syncing;
/** Stößt den Abgleich mit 3K an. Ohne force läuft er höchstens alle 6 Stunden (prüft der Server). */
export async function syncLiga(force = false): Promise<Record<string, any> | null> {
  if (syncing || !navigator.onLine || !S.who) return null;
  syncing = true;
  try {
    const { data } = await sb.auth.getSession();
    if (!data.session) return null;
    const r = await invoke('sync-3k', { force }, data.session.access_token);
    if (!r.ok) throw new Error(r.json.error || `Fehler ${r.status}`);
    if (!r.json.skipped) { await Promise.all([loadPlayers(), loadMatches(), loadGames(), loadSnapshots()]); emit(); }
    else if (force) { S.sync = r.json.last ?? S.sync; emit(); }
    return r.json;
  } finally { syncing = false; }
}

// ------------------------------------------------------------------ Autodarts
export interface AdStatus { connected: boolean; name?: string | null; last_sync?: string | null; last_result?: { added: number; skipped: number; partial: boolean; errors: string[] } | null; result?: AdStatus['last_result']; skipped?: string }
/** Edge Function autodarts aufrufen (nur mit eigenem Spielerkonto) */
export async function autodarts(body: Record<string, unknown>): Promise<AdStatus & { sent?: boolean }> {
  if (!navigator.onLine) throw new Error('Keine Verbindung zum Internet');
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet');
  const r = await invoke('autodarts', body, data.session.access_token);
  if (!r.ok) throw new Error(r.json.error || `Fehler ${r.status}`);
  if (r.json.result || body.action === 'disconnect') { await loadGames(); emit(); }
  return r.json;
}

const AD_STAT_KEY = 'dartclub.autodarts';
/** Schalter „Autodarts einbeziehen“ (Statistik und Bestes Einzel / Doppel, je Gerät, Standard an) */
export const withAd = () => { try { return localStorage.getItem(AD_STAT_KEY) !== '0'; } catch { return true; } };
export const toggleAd = () => { try { localStorage.setItem(AD_STAT_KEY, withAd() ? '0' : '1'); } catch { /* egal */ } };
const AD_KEY = 'dartclub.ad';
/** Merkt sich auf dem Gerät, dass der Spieler Autodarts verbunden hat (für den Abgleich beim Start) */
export function rememberAutodarts(on: boolean) { try { if (on) localStorage.setItem(AD_KEY, '0'); else localStorage.removeItem(AD_KEY); } catch { /* egal */ } }
/** Neue Autodarts-Spiele beim Start holen, höchstens alle 3 Stunden je Gerät; der erste große Abgleich läuft in Etappen */
export async function autoAutodarts() {
  let last: string | null = null;
  try { last = localStorage.getItem(AD_KEY); } catch { return; }
  if (last === null || !S.who?.player || Date.now() - Number(last) < 3 * 3600e3) return;
  try { localStorage.setItem(AD_KEY, String(Date.now())); } catch { /* egal */ }
  for (let i = 0; i < 10; i++) {
    const r = await autodarts({ action: 'sync' }).catch(() => null);
    if (!r) return;
    if (!r.connected) { rememberAutodarts(false); return; }
    if (!r.result?.partial) return;
  }
}

// ------------------------------------------------------------------ Zuschauer-Link (ohne Anmeldung)
export const viewerToken = (renew = false) => online<string>(sb.rpc('viewer_token', { p_renew: renew }));
export const viewerCode = () => online<string>(sb.rpc('viewer_code'));
export async function redeemViewerCode(code: string) {
  const t = await online<string | null>(sb.rpc('viewer_redeem', { p_code: code }));
  if (!t) throw new Error('Code falsch');
  return t;
}
/** Live-Stände über den Zuschauer-Link laden; füllt nur, was die Live-Ansicht braucht */
export async function loadViewer(token: string) {
  const r = await online<{ live: any[]; names: Record<string, string>; tournaments: Record<string, string> }>(sb.rpc('viewer_live', { p_token: token }));
  S.players = Object.entries(r.names).map(([id, name]) => ({ id, name, kind: 'mitglied', isAdmin: false, mustChange: false, archived: false, teams: [], captainOf: [] } as unknown as Player));
  S.tournaments = Object.entries(r.tournaments).map(([id, name]) => ({ id, name } as unknown as Tournament));
  S.live = r.live.filter(x => x.tournament_id).map(x => ({ id: x.id, tournamentId: x.tournament_id, matchKey: x.match_key, g: x.state as Game, updatedAt: x.updated_at }));
  emit();
}

// ------------------------------------------------------------------ Regel-Check (Ligaregelwerke)
/** Beginn der laufenden Saison einer Mannschaft: nach dem letzten Saisonwechsel, sonst alles Geladene */
const seasonStart = (teamId: string) => S.seasons.filter(s => s.team_id === teamId && s.archived_at).map(s => s.archived_at!.slice(0, 10)).sort().at(-1) ?? '0000';
/** Kontext für src/domain/rules: Kader, Spiele und Einsätze (gespielt aus 3K, geplant aus Aufstellungen) */
export function ruleCtx(): RuleCtx {
  const teams = S.teams.map(t => ({ id: t.id, league: t.league, sort: t.sort }));
  const members: Record<string, string[]> = {};
  for (const p of S.players) if (!p.archived) for (const t of p.teams) (members[t] ??= []).push(p.id);
  const matches = S.matches.map(m => ({ id: m.id, teamId: m.teamId, date: localDay(m.startsAt), competition: m.competition }))
    .filter(m => m.date >= seasonStart(m.teamId));
  const known = new Set(matches.map(m => m.id));
  const apps: Appearance[] = [];
  const played = new Set<string>();
  for (const l of S.liga) {
    const mm = /^3k:(\d+):/.exec(l.id);
    if (!mm || !l.teamId) continue;
    const matchId = '3k:' + mm[1];
    if (!known.has(matchId) && l.date < seasonStart(l.teamId)) continue;
    apps.push({ playerId: l.playerId, teamId: l.teamId, matchId, date: l.date, planned: false });
    played.add(matchId + '|' + l.playerId);
  }
  const t0 = today();
  for (const k of Object.keys(S.lineup)) {
    const [matchId, pid] = k.split('|'), m = matches.find(x => x.id === matchId);
    if (m && m.date >= t0 && !played.has(k)) apps.push({ playerId: pid, teamId: m.teamId, matchId, date: m.date, planned: true });
  }
  return { teams, members, matches, appearances: apps };
}
const localDay = (iso: string) => ymd(new Date(iso));

// ------------------------------------------------------------------ Aufnahmen je Leg (nur beim Öffnen eines Spiels)
const visitCache = new Map<string, ExtVisits | 'err'>();
const visitLoading = new Set<string>();
/**
 * Aufnahmen eines Liga- oder Autodarts-Spiels. Liefert undefined, solange sie geladen werden (dann folgt emit),
 * 'err' bei einem Fehler (z. B. offline), sonst die Aufnahmen. Werden nicht mit der Statistik geladen, damit der Start schlank bleibt.
 */
export function extVisits(id: string): ExtVisits | 'err' | undefined {
  const c = visitCache.get(id);
  if (c || visitLoading.has(id)) return c;
  visitLoading.add(id);
  const table = id.startsWith('ad:') ? 'autodarts_games' : 'liga_games';
  Promise.resolve(sb.from(table).select('id,visits').eq('id', id))
    .then(async ({ data, error }: any) => {
      if (error) { visitCache.set(id, 'err'); return; }
      let v: ExtVisits = data?.[0]?.visits ?? { pending: 1 };
      // Ligaspiel noch ohne Aufnahmen: gleich bei 3K holen lassen (einmal je Sitzung), statt auf den Abgleich zu warten
      if (table === 'liga_games' && !v.s && !visitLive.has(id)) {
        visitLive.add(id);
        v = await liveVisits(id).catch(() => v);
      }
      visitCache.set(id, v);
    })
    .catch(() => { visitCache.set(id, 'err'); })
    .finally(() => { visitLoading.delete(id); emit(); });
  return undefined;
}
const visitLive = new Set<string>();
async function liveVisits(id: string): Promise<ExtVisits> {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('nicht angemeldet');
  const r = await invoke('sync-3k', { visits: id }, data.session.access_token);
  if (!r.ok) throw new Error(r.json.error || `Fehler ${r.status}`);
  return r.json.visits ?? {};
}
/** Fehlversuch vergessen, damit erneut geladen wird */
export function retryVisits(id: string) { if (visitCache.get(id) === 'err') visitCache.delete(id); }
