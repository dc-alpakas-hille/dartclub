/**
 * Regel-Check für Aufstellungen anhand der Ligaregelwerke.
 *
 * MKL = Freie Dartliga Mühlenkreis (Regelwerk Stand Juli 2026)
 *  - 1.3.1 Mannschaft mit mindestens 6 Spielern
 *  - 1.4.3 Spieler in mehreren Mannschaften des Vereins: höchstens so viele Einsätze wie Spieltage der Stammstaffel
 *  - 1.4.4 Aushelfen: max. 1 Aushilfe je Mannschaft und Spieltag; nach oben immer, nach unten nur in die
 *          nächstniedrige Mannschaft; vorher schriftliche Genehmigung des Staffelleiters; nicht an den letzten 3 Spieltagen
 *  - 1.4.8 Einsätze nicht spielberechtigter Spieler werden als verloren gewertet
 * ODL = Open Darts League (Regelwerk Stand 19.02.2026)
 *  - §1 Aushelfen in einem anderen Team des Vereins: je Spieler einmal pro Halbserie
 *  - §5 mindestens 3, höchstens 9 Spieler pro Spiel
 *
 * Reine Funktionen ohne Zugriff auf den Speicher; die App liefert den Kontext.
 */

export type System = 'mkl' | 'odl';
export type Level = 'error' | 'warn' | 'info';
export interface Issue { level: Level; rule: string; text: string; playerId?: string }

export interface RTeam { id: string; league: string; sort: number }
export interface RMatch { id: string; teamId: string; date: string; competition: string }
/** Ein Einsatz: gespielt (aus 3K) oder geplant (Aufstellung eines kommenden Spiels) */
export interface Appearance { playerId: string; teamId: string; matchId: string; date: string; planned: boolean }

export interface RuleCtx {
  teams: RTeam[];
  /** Mannschaftszugehörigkeit laut Kader (aus 3K): teamId → Spieler */
  members: Record<string, string[]>;
  /** Spiele der laufenden Saison (Liga und Pokal) */
  matches: RMatch[];
  appearances: Appearance[];
}

/** Ligasystem aus dem Liganamen ("MKL A Liga", "ODL Division 1", "Mühlenkreisliga C" …) */
export function systemOf(league: string): System | null {
  if (/\bODL\b|open\s*darts/i.test(league)) return 'odl';
  if (/\bMKL\b|mühlenkreis|muehlenkreis/i.test(league)) return 'mkl';
  return null;
}
/** Spielklasse: MKL A=1 … D=4, ODL Division n = n; je kleiner, desto höher */
export function levelOf(league: string): number {
  const s = systemOf(league);
  if (s === 'mkl') { const m = league.match(/(?:MKL|liga)\s*([A-H])\b/i); return m ? m[1].toUpperCase().charCodeAt(0) - 64 : 50; }
  if (s === 'odl') { const m = league.match(/(\d+)/); return m ? Number(m[1]) : 50; }
  return 99;
}

/** Mannschaften des Vereins in einem System, von oben (erste Mannschaft) nach unten */
export function clubOrder(ctx: RuleCtx, sys: System): RTeam[] {
  return ctx.teams.filter(t => systemOf(t.league) === sys).sort((a, b) => levelOf(a.league) - levelOf(b.league) || a.sort - b.sort);
}

const ligaMatches = (ctx: RuleCtx, teamId: string) =>
  ctx.matches.filter(m => m.teamId === teamId && m.competition === 'Liga').sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

/** Stammmannschaft im System: die höchste Mannschaft, in deren Kader der Spieler steht */
export function homeTeam(ctx: RuleCtx, sys: System, pid: string): RTeam | null {
  return clubOrder(ctx, sys).find(t => (ctx.members[t.id] ?? []).includes(pid)) ?? null;
}
const isMember = (ctx: RuleCtx, teamId: string, pid: string) => (ctx.members[teamId] ?? []).includes(pid);

/** Halbserie (0 = Hinrunde, 1 = Rückrunde) eines Spiels innerhalb der Ligaspiele seiner Mannschaft */
export function halfOf(ctx: RuleCtx, m: RMatch): 0 | 1 {
  const ls = ligaMatches(ctx, m.teamId), i = ls.findIndex(x => x.id === m.id);
  return i >= 0 && i >= Math.ceil(ls.length / 2) ? 1 : 0;
}

/**
 * Aufstellung eines Spiels prüfen. `lineup` = die für dieses Spiel aufgestellten Spieler,
 * `declined` = Spieler, die abgesagt haben. Weitere Einsätze kommen aus ctx.appearances (ohne dieses Spiel).
 */
export function checkLineup(ctx: RuleCtx, matchId: string, lineup: string[], name: (pid: string) => string, declined: string[] = []): Issue[] {
  const m = ctx.matches.find(x => x.id === matchId);
  const t = m && ctx.teams.find(x => x.id === m.teamId);
  if (!m || !t) return [];
  const sys = systemOf(t.league), out: Issue[] = [];
  const others = ctx.appearances.filter(a => a.matchId !== matchId);

  for (const p of lineup) if (declined.includes(p)) out.push({ level: 'warn', rule: 'Zusage', text: `${name(p)} ist aufgestellt, hat aber abgesagt.`, playerId: p });
  if (!sys || m.competition !== 'Liga') return out;

  if (sys === 'odl' && lineup.length) {
    if (lineup.length < 3) out.push({ level: 'warn', rule: 'ODL §5', text: `Erst ${lineup.length} Spieler aufgestellt, mindestens 3 sind nötig.` });
    if (lineup.length > 9) out.push({ level: 'error', rule: 'ODL §5', text: `${lineup.length} Spieler aufgestellt, erlaubt sind höchstens 9.` });
  }

  const order = clubOrder(ctx, sys), tIdx = order.findIndex(x => x.id === t.id);
  const helpers: string[] = [];
  for (const p of lineup) {
    if (isMember(ctx, t.id, p)) continue;
    const home = homeTeam(ctx, sys, p);
    if (!home) {
      out.push({ level: 'error', rule: sys === 'mkl' ? 'MKL 1.4.8' : 'ODL §1', playerId: p,
        text: `${name(p)} steht in keinem ${sys === 'mkl' ? 'MKL' : 'ODL'}-Kader des Vereins und ist nicht spielberechtigt${sys === 'mkl' ? ' (Einsatz wird als verloren gewertet)' : ''}.` });
      continue;
    }
    helpers.push(p);
    if (sys === 'mkl') {
      const hIdx = order.findIndex(x => x.id === home.id);
      if (tIdx > hIdx + 1) out.push({ level: 'error', rule: 'MKL 1.4.4', playerId: p,
        text: `${name(p)} (${home.league}) darf nach unten nur in der nächstniedrigen Mannschaft aushelfen, nicht in ${t.league}.` });
      const ls = ligaMatches(ctx, t.id), pos = ls.findIndex(x => x.id === m.id);
      // erst sinnvoll, wenn der Spielplan der Saison bekannt ist (mind. 6 Ligaspiele)
      if (ls.length >= 6 && pos >= ls.length - 3) out.push({ level: 'error', rule: 'MKL 1.4.4', playerId: p,
        text: `${name(p)}: An den letzten drei Spieltagen ist kein Aushelfen erlaubt (Spieltag ${pos + 1} von ${ls.length}).` });
    } else {
      const half = halfOf(ctx, m);
      const before = others.filter(a => a.playerId === p && a.teamId !== home.id && systemOf(ctx.teams.find(x => x.id === a.teamId)?.league ?? '') === 'odl'
        && (() => { const mm = ctx.matches.find(x => x.id === a.matchId); return mm ? halfOf(ctx, mm) === half : false; })());
      if (before.length) out.push({ level: 'error', rule: 'ODL §1', playerId: p,
        text: `${name(p)} hat in der ${half ? 'Rückrunde' : 'Hinrunde'} schon in einem anderen Team ausgeholfen (am ${before.map(b => fmtDate(b.date)).join(', ')}); erlaubt ist einmal pro Halbserie.` });
    }
  }
  if (sys === 'mkl' && helpers.length > 1) out.push({ level: 'error', rule: 'MKL 1.4.4',
    text: `${helpers.length} Aushilfen aufgestellt (${helpers.map(name).join(', ')}), erlaubt ist eine je Spieltag.` });
  if (sys === 'mkl' && helpers.length) out.push({ level: 'info', rule: 'MKL 1.4.4',
    text: `Aushilfe nur mit vorheriger schriftlicher Genehmigung des Staffelleiters (E-Mail).` });

  // MKL 1.4.3: Einsätze über alle Mannschaften höchstens so viele wie Spieltage der Stammstaffel
  if (sys === 'mkl') for (const p of lineup) {
    const home = homeTeam(ctx, sys, p);
    if (!home) continue;
    const used = new Set(others.filter(a => a.playerId === p && systemOf(ctx.teams.find(x => x.id === a.teamId)?.league ?? '') === 'mkl').map(a => a.matchId));
    const total = used.size + 1, limit = ligaMatches(ctx, home.id).length;
    if (!limit) continue;
    if (total > limit) out.push({ level: 'error', rule: 'MKL 1.4.3', playerId: p,
      text: `${name(p)} käme auf ${total} Einsätze, erlaubt sind ${limit} (Spieltage in ${home.league}).` });
    else if (total === limit && (t.id !== home.id || [...used].some(id => ctx.matches.find(x => x.id === id)?.teamId !== home.id))) out.push({ level: 'warn', rule: 'MKL 1.4.3', playerId: p,
      text: `${name(p)}: letzter erlaubter Einsatz der Saison (${limit} von ${limit}).` });
  }
  return out;
}

/** Hinweise je Mannschaft, unabhängig von einem Spiel */
export function checkTeam(ctx: RuleCtx, teamId: string): Issue[] {
  const t = ctx.teams.find(x => x.id === teamId);
  if (!t) return [];
  const n = (ctx.members[teamId] ?? []).length;
  if (systemOf(t.league) === 'mkl' && n < 6) return [{ level: 'warn', rule: 'MKL 1.3.1', text: `${t.league}: nur ${n} Spieler im Kader, mindestens 6 sind vorgeschrieben.` }];
  return [];
}

export interface UsageRow { playerId: string; home: RTeam; apps: Record<string, number>; helper: number; limit: number | null; halves?: [number, number] }
/** Einsätze der Saison je Spieler und System (gespielt + geplant), für die Übersicht */
export function usage(ctx: RuleCtx, sys: System): UsageRow[] {
  const rows = new Map<string, UsageRow>();
  for (const a of ctx.appearances) {
    const t = ctx.teams.find(x => x.id === a.teamId);
    if (!t || systemOf(t.league) !== sys) continue;
    const m = ctx.matches.find(x => x.id === a.matchId);
    if (m && m.competition !== 'Liga') continue;
    const home = homeTeam(ctx, sys, a.playerId) ?? t;
    const r = rows.get(a.playerId) ?? { playerId: a.playerId, home, apps: {}, helper: 0, limit: sys === 'mkl' ? ligaMatches(ctx, home.id).length || null : null, halves: sys === 'odl' ? [0, 0] : undefined };
    r.apps[a.teamId] = (r.apps[a.teamId] ?? 0) + 1;
    if (a.teamId !== home.id) { r.helper++; if (r.halves && m) r.halves[halfOf(ctx, m)]++; }
    rows.set(a.playerId, r);
  }
  return [...rows.values()];
}

const fmtDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
