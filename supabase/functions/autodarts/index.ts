// Autodarts: eigenes Konto verbinden (Anmeldung per E-Mail-Code oder Passwort) und X01-Spiele
// (nur 501 gegen echte Gegner, also ohne Bots und Solo) in die Statistik übernehmen. Autodarts hat keine offizielle Export-Schnittstelle; hier wird
// dieselbe Schnittstelle genutzt wie von play.autodarts.com. Gespeichert wird nur das
// Erneuerungs-Token (nie das Passwort), und nur der Server kann es lesen.
//
// Aktionen (POST, JSON):
//   { action: 'status' }                       → Verbindung des angemeldeten Spielers
//   { action: 'code', email }                  → Autodarts schickt einen Anmeldecode per Mail
//   { action: 'verify', email, code }          → Code prüfen, verbinden, erste Spiele holen
//   { action: 'login', email, password }       → wie verify, mit Passwort statt Code
//   { action: 'sync' }                         → neue Spiele holen
//   { action: 'disconnect', purge? }           → Verbindung trennen (purge: übernommene Spiele löschen)
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { adminClient, cors, json, publishableKey } from '../_shared/util.ts';
import { bands } from '../_shared/bands.ts';

type Any = Record<string, any>;
const AUTH = 'https://api.autodarts.com/auth/v1';
const AS = 'https://api.autodarts.com/as/v0';
const CLIENT = 'autodarts-play';
const PAGE = 50;
const BUDGET_MS = 90_000;
/** Beim ersten Abgleich höchstens so viele Spiele zurück (danach nur neue) */
const FIRST_MAX = 1000;

class AdError extends Error { constructor(msg: string, public status = 400) { super(msg); } }

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
let lastCall = 0;

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + 250 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20_000);
    try {
      const r = await fetch(url, {
        ...init, signal: ctl.signal,
        headers: { Accept: 'application/json', 'Content-Type': 'application/json', Origin: 'https://play.autodarts.com', Referer: 'https://play.autodarts.com/', ...(init.headers ?? {}) },
      });
      if ((r.status === 429 || r.status >= 500) && attempt < 3) {
        const ra = Number(r.headers.get('Retry-After'));
        await sleep(Number.isFinite(ra) && ra > 0 ? Math.min(ra, 15) * 1000 : 1200 * 2 ** attempt);
        continue;
      }
      return r;
    } finally { clearTimeout(timer); }
  }
}

/** Anmelde-Schnittstelle von Autodarts; Fehler als verständlicher Text */
async function auth(path: string, body: Any): Promise<Any> {
  const r = await call(`${AUTH}${path}`, { method: 'POST', body: JSON.stringify({ ...body, client_id: CLIENT }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const code = j?.error?.code ?? j?.error ?? '';
    const msg = ({
      invalid_credentials: 'E-Mail oder Passwort stimmt nicht.',
      invalid_code: 'Der Code stimmt nicht oder ist abgelaufen.',
      invalid_otp: 'Der Code stimmt nicht oder ist abgelaufen.',
      expired_code: 'Der Code ist abgelaufen. Bitte einen neuen anfordern.',
      disabled_account: 'Dieses Autodarts-Konto ist gesperrt.',
      invalid_grant: 'Die Verbindung zu Autodarts ist abgelaufen. Bitte neu verbinden.',
    } as Record<string, string>)[code] ?? (j?.error?.message || j?.error_description || `Autodarts antwortet mit Fehler ${r.status}`);
    throw new AdError(msg, r.status === 401 || r.status === 400 ? 400 : 502);
  }
  return j;
}

const claims = (jwt: string): Any => {
  try { return JSON.parse(atob(jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return {}; }
};

async function api(path: string, token: string, params?: Record<string, string | number>): Promise<any> {
  const q = params ? '?' + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString() : '';
  const r = await call(`${AS}${path}${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 404) return null;
  if (!r.ok) throw new AdError(`Autodarts antwortet mit Fehler ${r.status} bei ${path}`, 502);
  return r.json();
}

// ------------------------------------------------------------------ Auswertung eines Spiels
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const listOf = (x: any): any[] => (Array.isArray(x) ? x : Array.isArray(x?.items) ? x.items : Array.isArray(x?.matches) ? x.matches : Array.isArray(x?.data) ? x.data : []);

/** Index des eigenen Spielers in einem Spiel (nach Autodarts-Benutzer, sonst nach Name) */
function myIndex(players: Any[], userId: string, names: string[]): number {
  const lc = names.map(s => s.trim().toLowerCase()).filter(Boolean);
  let i = players.findIndex(p => [p.userId, p.user?.id, p.user_id].includes(userId));
  if (i < 0) i = players.findIndex(p => lc.includes(String(p.name ?? p.user?.name ?? '').trim().toLowerCase()));
  return i;
}

/** Wert für Spieler i aus einer Liste je Spieler (nach Index oder playerId) */
function forPlayer(arr: any, i: number, pid?: string): Any | null {
  if (!Array.isArray(arr)) return null;
  return arr.find((s: Any) => pid && (s?.playerId === pid || s?.player_id === pid)) ?? arr[i] ?? null;
}

/** Eine Aufnahme: Punkte, Darts, überworfen, Felder der einzelnen Darts (z. B. T20, D16, 25, Bull, – für daneben) */
export type Visit = { p: number; n: number; b?: 1; t?: string[] };

/** Name eines Darts aus Autodarts (segment.name, sonst aus Feld und Multiplikator) */
export function dartName(x: Any): string {
  const sg = x?.segment ?? x;
  const num = n(sg?.number), mul = sg?.multiplier;
  const nm = String(sg?.name ?? '').trim();
  if (nm) {
    if (/^(m|miss|outside|out)/i.test(nm) && !/^m?25$/i.test(nm)) return '–';
    if (/^(bull|db|d25|50)$/i.test(nm)) return 'Bull';
    if (/^(25|s25|sb)$/i.test(nm)) return '25';
    return nm.toUpperCase();
  }
  if (mul == null || !n(mul) || !num) return '–';
  if (num === 25) return n(mul) === 2 ? 'Bull' : '25';
  return `${n(mul) === 3 ? 'T' : n(mul) === 2 ? 'D' : 'S'}${num}`;
}

export function visitOf(t: Any): Visit {
  const throws: Any[] = Array.isArray(t.throws) ? t.throws : [];
  const p = n(t.points ?? t.score ?? t.roundScore);
  const nd = n(t.dartsThrown) || n(t.darts) || throws.length || 3;
  return { p: t.busted ? 0 : p, n: nd, ...(t.busted ? { b: 1 as const } : {}), ...(throws.length ? { t: throws.map(dartName) } : {}) };
}

/** Aufnahmen von Spieler i je Leg (leer, wenn Autodarts keine Würfe liefert) */
export function visitsOf(stats: Any, i: number, pid?: string): Visit[][] {
  const games: Any[] = Array.isArray(stats.games) ? stats.games : Array.isArray(stats.legs) ? stats.legs : [];
  const out = games.map(g => (Array.isArray(g.turns) ? g.turns.filter((t: Any) => t.playerId === pid || t.player === i || t.playerIndex === i) : []).map(visitOf));
  return out.some(l => l.length) ? out : [];
}

/** Aufnahmen beider Seiten für die Spalte visits */
function visitsCol(st: Any, i: number, ip: string | undefined, oi: number, op: string | undefined) {
  const s = visitsOf(st, i, ip), o = oi >= 0 ? visitsOf(st, oi, op) : [];
  return s.length ? { s, ...(o.length ? { o } : {}) } : {};
}

/**
 * X01-Werte im Format der App (wie Training und Liga):
 * pts/darts Punkte und Darts, f9p/f9d erste neun Darts je Leg, n100 100–139, n140 140–179, n180,
 * coH/coD Checkouts und Darts aufs Doppel, hi höchstes Checkout, best wenigste Darts in einem gewonnenen Leg.
 */
export function summarize(stats: Any, i: number, pid?: string) {
  const ms = forPlayer(stats.matchStats ?? stats.stats ?? stats.playerStats, i, pid);
  if (!ms || !n(ms.dartsThrown)) return null;
  const games: Any[] = Array.isArray(stats.games) ? stats.games : Array.isArray(stats.legs) ? stats.legs : [];
  // Werte je Leg in Spielreihenfolge: Darts, Punkte, gewonnen, Checkout (wie bei den Ligaspielen aus 3K)
  const legs: { d: number; s: number; w: boolean; co: number | null }[] = [];
  for (const g of games) {
    const winIdx = g.winner ?? g.winnerIndex;
    const won = (g.winnerPlayerId != null && pid != null) ? g.winnerPlayerId === pid : winIdx === i;
    const ls = forPlayer(g.stats ?? g.legStats ?? g.playerStats, i, pid);
    const turns: Any[] = Array.isArray(g.turns) ? g.turns.filter((t: Any) => t.playerId === pid || t.player === i || t.playerIndex === i) : [];
    let d = n(ls?.dartsThrown), sc = n(ls?.score);
    if (!d && turns.length) d = turns.reduce((a: number, t: Any) => a + (n(t.dartsThrown) || (Array.isArray(t.throws) ? t.throws.length : 3)), 0);
    if (!sc && turns.length) sc = turns.reduce((a: number, t: Any) => a + (t.busted ? 0 : n(t.points ?? t.score)), 0);
    const co = won ? (n(ls?.checkoutPoints) || n(turns[turns.length - 1]?.points) || null) : null;
    legs.push({ d, s: sc, w: won, co });
  }
  const legDarts = legs.filter(l => l.w && l.d).map(l => l.d);
  const legsW = legs.filter(l => l.w).length;
  const legsP = games.length || n(ms.legs) || n(ms.legsPlayed);
  const f9p = n(ms.first9Score), f9avg = n(ms.first9Average);
  const f9d = f9p && f9avg ? Math.round((f9p * 3) / f9avg) : Math.min(n(ms.dartsThrown), 9 * Math.max(1, legsP));
  return {
    pts: n(ms.score) || Math.round((n(ms.average) * n(ms.dartsThrown)) / 3),
    darts: n(ms.dartsThrown),
    f9p: f9p || Math.round((f9avg * f9d) / 3), f9d,
    n100: n(ms.plus100), n140: n(ms.plus140) + n(ms.plus170), n180: n(ms.total180),
    coH: n(ms.checkoutsHit) || legsW, coD: n(ms.checkouts),
    hi: n(ms.checkoutPoints), best: legDarts.length ? Math.min(...legDarts) : 0,
    legsW: legsW || n(ms.checkoutsHit), legsP,
    ...bands(visitsOf(stats, i, pid)),   // n60, n80
    // Leg-Liste nur, wenn sie brauchbar ist (Darts je Leg bekannt)
    ...(legs.length && legs.every(l => l.d) ? { legs } : {}),
  };
}

const localDay = (iso: string) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

// ------------------------------------------------------------------ Abgleich
async function accessToken(db: SupabaseClient, link: Any): Promise<string> {
  let t: Any;
  try { t = await auth('/refresh', { refresh_token: link.refresh_token }); }
  catch (e) {
    if (e instanceof AdError && e.status === 400) {
      await db.from('autodarts_links').update({ refresh_token: null }).eq('player_id', link.player_id);
      throw new AdError('Die Verbindung zu Autodarts ist abgelaufen. Bitte unter Konto neu verbinden.', 409);
    }
    throw e;
  }
  // Autodarts gibt bei jeder Erneuerung ein neues Token aus; das alte gilt danach nicht mehr
  if (t.refresh_token) await db.from('autodarts_links').update({ refresh_token: t.refresh_token }).eq('player_id', link.player_id);
  return t.access_token;
}

async function sync(db: SupabaseClient, link: Any, names: string[]) {
  const deadline = Date.now() + BUDGET_MS;
  const token = await accessToken(db, link);
  const { data: have } = await db.from('autodarts_games').select('id').eq('player_id', link.player_id);
  const known = new Set((have ?? []).map(r => r.id as string));
  const first = known.size === 0;
  const res = { added: 0, skipped: 0, seen: 0, partial: false, errors: [] as string[] };

  for (let page = 0; ; page++) {
    const list = await api('/matches/filter', token, { size: PAGE, page, sort: '-finished_at', variant: 'X01' });
    const items = listOf(list);
    if (!items.length) break;
    let reachedKnown = false;
    for (const m of items) {
      if (Date.now() > deadline) { res.partial = true; break; }
      const id = `ad:${m.id}`;
      res.seen++;
      if (known.has(id)) { reachedKnown = true; continue; }
      if (String(m.variant ?? 'X01').toUpperCase() !== 'X01' || !(m.finishedAt ?? m.finished_at)) { res.skipped++; continue; }
      // schon an der Liste erkennbar: anderer Startwert oder nur Bots/Solo → ohne Statistik-Abruf überspringen
      if (m.settings?.baseScore != null && n(m.settings.baseScore) !== 501) { res.skipped++; continue; }
      if (Array.isArray(m.players) && m.players.length && m.players.filter((p: Any) => !p.cpuPPR && !p.cpu && !p.bot).length < 2) { res.skipped++; continue; }
      try {
        const st = await api(`/matches/${m.id}/stats`, token);
        if (!st) { res.skipped++; continue; }
        const players: Any[] = st.players ?? m.players ?? [];
        const i = myIndex(players, link.ad_user, names);
        if (i < 0) { res.skipped++; continue; }
        // nur 501 gegen echte Gegner (keine Bots, kein Solo)
        const settings = { baseScore: st.settings?.baseScore ?? m.settings?.baseScore ?? st.baseScore ?? m.baseScore };
        const humans = players.filter((p, k) => k !== i && !p.cpuPPR && !p.cpu && !p.bot);
        if (n(settings.baseScore) !== 501 || !humans.length) { res.skipped++; continue; }
        const me = players[i];
        const s = summarize(st, i, me?.id);
        if (!s) { res.skipped++; continue; }
        const oi = players.length === 2 ? 1 - i : -1;
        const os = oi >= 0 ? summarize(st, oi, players[oi]?.id) : null;
        // nur fertig gespielte Matches: es gibt einen Sieger, und er hat das Ziel erreicht (z. B. 3 Legs bei „First to 3“).
        // Abgebrochene Spiele (0:0, 1:0 …) zählen nicht.
        // Sieger laut Autodarts (Index); fehlt er, zählt nur der Leg-Stand
        const win = st.winner ?? m.winner;
        if (typeof win === 'number' && win < 0) { res.skipped++; continue; }
        const mine = s.legsW, theirs = os?.legsW ?? (s.legsP - s.legsW);
        const lead = Math.max(mine, theirs), trail = Math.min(mine, theirs);
        const target = n(st.legs ?? m.legs ?? st.settings?.legs ?? m.settings?.legs ?? m.targetLegs);
        const sets = n(st.sets ?? m.sets ?? m.targetSets);
        if (!lead || lead === trail || (!sets && target && lead < target)) { res.skipped++; continue; }
        const opp = humans.map(p => String(p.name ?? p.user?.name ?? 'Gegner')).join(', ');
        const winner = st.winner ?? m.winner;
        const finished = m.finishedAt ?? m.finished_at ?? st.finishedAt;
        const { error } = await db.from('autodarts_games').upsert({
          id, player_id: link.player_id, played_at: finished, played_on: localDay(finished),
          base_score: n(settings.baseScore) || null, opponent: opp || null,
          kind: m.type ?? st.type ?? null,
          won: typeof winner === 'number' ? winner === i : s.legsW > (os?.legsW ?? s.legsP - s.legsW), legs: s.legsP ? `${s.legsW}:${s.legsP - s.legsW}` : null,
          summary: s, opp: os, visits: visitsCol(st, i, me?.id, oi, players[oi]?.id),
        }, { onConflict: 'id' });
        if (error) res.errors.push(error.message); else { res.added++; known.add(id); }
      } catch (e) { res.errors.push(e instanceof Error ? e.message : String(e)); }
    }
    if (res.partial || reachedKnown || items.length < PAGE || (first && res.seen >= FIRST_MAX)) break;
    if (list?.total_pages != null && page + 1 >= list.total_pages) break;
  }
  if (!res.partial) await backfillVisits(db, link, names, token, deadline, res);
  return res;
}

/**
 * Aufnahmen für Spiele nachladen, die vor dieser Funktion übernommen wurden (neueste zuerst, so viele die Zeit erlaubt;
 * der Rest folgt beim nächsten Abgleich). Ändert nur die Spalte visits, nie die Statistik.
 */
async function backfillVisits(db: SupabaseClient, link: Any, names: string[], token: string, deadline: number, res: { partial: boolean; errors: string[] }) {
  const { data: todo } = await db.from('autodarts_games').select('id').eq('player_id', link.player_id).is('visits', null)
    .order('played_at', { ascending: false }).limit(200);
  for (const { id } of todo ?? []) {
    if (Date.now() > deadline) { res.partial = true; return; }
    try {
      const st = await api(`/matches/${String(id).slice(3)}/stats`, token);
      let visits: Any = {};
      if (st) {
        const players: Any[] = st.players ?? [];
        const i = myIndex(players, link.ad_user, names);
        if (i >= 0) { const oi = players.length === 2 ? 1 - i : -1; visits = visitsCol(st, i, players[i]?.id, oi, players[oi]?.id); }
      }
      const { error } = await db.from('autodarts_games').update({ visits }).eq('id', id).eq('player_id', link.player_id);
      if (error) res.errors.push(error.message);
    } catch (e) { res.errors.push(e instanceof Error ? e.message : String(e)); }
  }
}

// ------------------------------------------------------------------ Einstieg
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
    });
    const { data: who } = await caller.rpc('whoami');
    if (!who?.player) return json({ error: 'Bitte mit deinem Spielerkonto anmelden' }, 401);
    const pid = who.player as string;
    const body = await req.json().catch(() => ({})) as Any;
    const db = adminClient();
    const { data: me } = await db.from('players').select('name, aliases').eq('id', pid).single();
    const names = [me?.name ?? '', ...(me?.aliases ?? [])];
    const { data: link } = await db.from('autodarts_links').select('*').eq('player_id', pid).maybeSingle();
    const status = (l: Any | null) => l ? { connected: !!l.refresh_token, name: l.ad_name, last_sync: l.last_sync, last_result: l.last_result } : { connected: false };

    switch (body.action) {
      case 'status': return json(status(link));

      case 'code': {
        const email = String(body.email ?? '').trim();
        if (!email.includes('@')) return json({ error: 'Bitte die E-Mail-Adresse deines Autodarts-Kontos eingeben' }, 400);
        await auth('/login/otp', { email });
        return json({ sent: true });
      }

      case 'verify': case 'login': {
        const email = String(body.email ?? '').trim();
        const t = body.action === 'verify'
          ? await auth('/login/otp/verify', { email, code: String(body.code ?? '').trim() })
          : await auth('/login', { username: email, password: String(body.password ?? '') });
        if (!t.refresh_token || !t.access_token) throw new AdError('Autodarts hat keine Anmeldung zurückgegeben', 502);
        const c = claims(t.access_token);
        const row = { player_id: pid, ad_user: c.sub, ad_name: c.preferred_username ?? c.name ?? email, refresh_token: t.refresh_token, connected_at: new Date().toISOString() };
        // dasselbe Autodarts-Konto darf nur an einem Spieler hängen
        const { data: other } = await db.from('autodarts_links').select('player_id').eq('ad_user', c.sub).neq('player_id', pid).maybeSingle();
        if (other) return json({ error: 'Dieses Autodarts-Konto ist schon mit einem anderen Spieler verbunden' }, 409);
        const { error } = await db.from('autodarts_links').upsert(row, { onConflict: 'player_id' });
        if (error) throw error;
        const fresh = { ...link, ...row };
        const r = await runSync(db, fresh, names);
        return json({ ...status({ ...fresh, ...r.saved }), result: r.result });
      }

      case 'sync': {
        if (!link?.refresh_token) return json({ error: 'Kein Autodarts-Konto verbunden' }, 409);
        if (link.last_sync && Date.now() - Date.parse(link.last_sync) < 60_000) return json({ ...status(link), skipped: 'gerade erst abgeglichen' });
        const r = await runSync(db, link, names);
        return json({ ...status({ ...link, ...r.saved }), result: r.result });
      }

      case 'disconnect': {
        if (link?.refresh_token) await call(`${AUTH}/logout`, { method: 'POST', body: JSON.stringify({ refresh_token: link.refresh_token }) }).catch(() => {});
        await db.from('autodarts_links').delete().eq('player_id', pid);
        if (body.purge) await db.from('autodarts_games').delete().eq('player_id', pid);
        return json({ connected: false });
      }
    }
    return json({ error: 'Unbekannte Aktion' }, 400);
  } catch (e) {
    if (e instanceof AdError) return json({ error: e.message }, e.status);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

async function runSync(db: SupabaseClient, link: Any, names: string[]) {
  const { data: fresh } = await db.from('autodarts_links').select('*').eq('player_id', link.player_id).single();
  const result = await sync(db, fresh ?? link, names);
  const saved = { last_sync: new Date().toISOString(), last_result: result };
  await db.from('autodarts_links').update(saved).eq('player_id', link.player_id);
  return { result, saved };
}
