/**
 * Turnierbaum als reine Ableitung: Konfiguration + Teilnehmer (in Setzreihenfolge) + Ergebnisse
 * ergeben jederzeit denselben Stand. Gespeichert werden nur Ergebnisse je Spielschlüssel.
 * So können mehrere Tablets gleichzeitig Ergebnisse eintragen, ohne sich zu überschreiben.
 */

export type TourFormat = 'ko' | 'grp' | 'liga';
export interface TourCfg {
  fmt: TourFormat; groups: number; adv: number;
  bo: { grp: number; r: number; qf: number; sf: number; f: number };
  start: number; dout: boolean; boards: number; seed: 'avg' | 'rand';
  /** true = Format folgt automatisch der Teilnehmerzahl (bis jemand es von Hand ändert) */
  auto?: boolean;
  /** false = Spaßturnier: Spiele zählen nicht in die persönliche Statistik */
  stats?: boolean;
  /** Doppelturnier: erster Spieler eines Teams → Partner. Teilnehmer (entrants) sind die ersten Spieler. */
  pairs?: Record<string, string>;
  /** Gruppenspiele heißen nach dem Spielerpaar statt nach der Position (ab einem nachgetragenen Teilnehmer) */
  pk?: boolean;
  /** Zurückgezogene Teilnehmer (Platz-ID): alle ihre Spiele zählen als 0:x verloren */
  withdrawn?: string[];
  /** Ersatzspieler: ursprünglicher Spieler → neuer Spieler (Ergebnisse bleiben am Platz, Statistik beim jeweiligen Spieler) */
  subs?: Record<string, string>;
  /** Von Hand geänderte Gruppeneinteilung (nach dem Verschieben/Tauschen); sonst automatisch nach Setzliste */
  fixed?: string[][];
}

/** Wer spielt aktuell auf diesem Platz? (Ersatz-Kette auflösen) */
export function occ(c: TourCfg, id: string): string {
  let x = id;
  for (let i = 0; i < 10 && c.subs?.[x]; i++) x = c.subs[x];
  return x;
}
/** status open = Anmeldung läuft, running = ausgelost; kind weekly = automatisches Mittwochsturnier */
export interface Tournament { id: string; name: string; date: string; cfg: TourCfg; entrants: string[]; createdBy?: string | null; status?: 'open' | 'running'; kind?: string | null }
export interface TourResult { key: string; la: number | null; lb: number | null; board: number | null; pa?: string | null; pb?: string | null; gameId?: string | null }

export interface TMatch {
  key: string; stage: 'g' | 'k'; g?: number; r: number; i: number; size?: number;
  a: string | null; b: string | null; la: number | null; lb: number | null;
  win: string | null; bye?: boolean; board: number | null; bo: number;
  /** kampflos gewertet, weil ein Teilnehmer zurückgezogen hat */
  wo?: boolean;
}
export interface TableRow { p: string; sp: number; w: number; lf: number; la: number }
/** lucky = über die Bestenliste der Nächstplatzierten nachgerückt (z. B. beste Gruppendritte) – vor Ende der Gruppenphase vorläufig */
export interface TourView { groups: string[][] | null; matches: TMatch[]; done: boolean; champ: string | null; lucky?: string[]; koSize?: number }

export const roundName = (n: number) => n === 2 ? 'Finale' : n === 4 ? 'Halbfinale' : n === 8 ? 'Viertelfinale' : n === 16 ? 'Achtelfinale' : 'Runde der ' + n;
export const boForSize = (c: TourCfg, n: number) => n === 2 ? c.bo.f : n === 4 ? c.bo.sf : n === 8 ? c.bo.qf : c.bo.r;
export const suggestBo = (n: number) => { const x = n <= 8 ? 5 : 3; return { grp: x, r: x, qf: x, sf: 7, f: 7 }; };

/**
 * Format nach Teilnehmerzahl, damit jeder möglichst viele Spiele hat:
 * unter 8 jeder gegen jeden, ab 8 Gruppen (je bis 6 Spieler) mit K.-o.-Runde der besten zwei.
 */
export function autoCfg(n: number, base: TourCfg): TourCfg {
  const grp = n >= 8, groups = n <= 12 ? 2 : n <= 17 ? 3 : 4;
  return { ...base, fmt: grp ? 'grp' : 'liga', groups, adv: 2, bo: suggestBo(n), auto: true };
}

/** Spiele je Spieler (ohne K.-o.-Runde) und Größe der K.-o.-Runde, für die Anzeige */
export function planInfo(c: TourCfg, n: number): string {
  if (n < 2) return 'Mindestens 2 Teilnehmer nötig';
  if (c.fmt === 'liga') return `${n - 1} Spiele für jeden`;
  if (c.fmt === 'ko') return `K.-o.-System, ${Math.ceil(Math.log2(n))} Runden`;
  const sizes = groupsOf(c, Array.from({ length: n }, (_, i) => String(i))).map(g => g.length), lo = Math.min(...sizes) - 1, hi = Math.max(...sizes) - 1;
  const size = koSizeFor(c.groups, c.adv), extra = size - c.groups * c.adv;
  return `${c.groups} Gruppen, ${lo === hi ? lo : `${lo} bis ${hi}`} Gruppenspiele für jeden, dann ${roundName(size)} mit ${size}${extra > 0 ? ` (je ${c.adv} pro Gruppe + die ${extra} besten ${c.adv + 1}.)` : ''}`;
}

export function seedOrder(n: number): number[] {
  let o = [1];
  while (o.length < n) { const m = o.length * 2; o = o.flatMap(x => [x, m + 1 - x]); }
  return o;
}

export function groupsOf(cfg: TourCfg, entrants: string[]): string[][] {
  const g = cfg.fmt === 'liga' ? 1 : cfg.groups;
  const out: string[][] = Array.from({ length: g }, () => []);
  entrants.forEach((p, i) => { const row = Math.floor(i / g); out[row % 2 ? g - 1 - (i % g) : i % g].push(p); });
  return out;
}

export function table(matches: TMatch[], group: string[], gi: number): TableRow[] {
  const rows = group.map(p => ({ p, sp: 0, w: 0, lf: 0, la: 0 }));
  const f = (p: string) => rows.find(x => x.p === p)!;
  for (const m of matches) {
    if (m.stage !== 'g' || m.g !== gi || !m.win || !m.a || !m.b) continue;
    const A = f(m.a), B = f(m.b);
    A.sp++; B.sp++; A.lf += m.la!; A.la += m.lb!; B.lf += m.lb!; B.la += m.la!; f(m.win).w++;
  }
  return rows.sort((x, y) => y.w - x.w || (y.lf - y.la) - (x.lf - x.la) || y.lf - x.lf);
}

/** K.-o.-Feld nach Gruppen: immer eine Zweierpotenz (4, 8, 16 …), aufgefüllt mit den besten Nächstplatzierten */
export const koSizeFor = (groups: number, adv: number) => 2 ** Math.ceil(Math.log2(Math.max(2, groups * adv)));

/** Vergleich über Gruppen hinweg (verschieden große Gruppen): Siegquote, dann Leg-Differenz und Legs je Spiel */
function quality(r: TableRow) {
  const sp = r.sp || 1;
  return [r.w / sp, (r.lf - r.la) / sp, r.lf / sp];
}
const better = (a: TableRow, b: TableRow) => { const x = quality(a), y = quality(b); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; };

/**
 * Wer kommt weiter? Je Gruppe die ersten adv, dazu so viele Nächstplatzierte (beste Dritte, dann Vierte …),
 * bis das K.-o.-Feld voll ist. Reihenfolge = Setzliste: alle Ersten (bester zuerst), dann alle Zweiten usw.
 */
export function qualifiers(c: TourCfg, tables: TableRow[][]): { ko: string[]; lucky: string[]; size: number } {
  const size = koSizeFor(tables.length, c.adv), ko: string[] = [], lucky: string[] = [];
  for (let k = 0; ko.length < size; k++) {
    const tier = tables.map(T => T[k]).filter(Boolean).sort(better);
    if (!tier.length) break;
    const take = k < c.adv ? tier : tier.slice(0, size - ko.length);
    for (const r of take) { ko.push(r.p); if (k >= c.adv) lucky.push(r.p); }
  }
  return { ko, lucky, size };
}

/** Erste K.-o.-Runde: Spieler aus derselben Gruppe möglichst nicht gleich gegeneinander (Tausch der Gesetzten weiter unten) */
function avoidSameGroup(slots: (string | null)[], grp: Map<string, number>) {
  const clash = (i: number) => { const a = slots[2 * i], b = slots[2 * i + 1]; return !!a && !!b && grp.get(a) === grp.get(b); };
  const pairs = slots.length / 2;
  for (let i = 0; i < pairs; i++) {
    if (!clash(i)) continue;
    for (let d = 1; d < pairs; d++) {
      const j = (i + d) % pairs;
      [slots[2 * i + 1], slots[2 * j + 1]] = [slots[2 * j + 1], slots[2 * i + 1]];
      if (!clash(i) && !clash(j)) break;
      [slots[2 * i + 1], slots[2 * j + 1]] = [slots[2 * j + 1], slots[2 * i + 1]];
    }
  }
}

/** Feste Gruppen: nur echte Teilnehmer, später nachgetragene kommen in die kleinste Gruppe */
function fixedGroups(fixed: string[][], entrants: string[]): string[][] {
  const inside = new Set(entrants), out = fixed.map(G => G.filter(p => inside.has(p)));
  const placed = new Set(out.flat());
  for (const p of entrants) if (!placed.has(p)) out.reduce((a, b) => (b.length < a.length ? b : a)).push(p);
  return out;
}

/**
 * Spieler in eine andere Gruppe verschieben (to = Gruppenindex) oder mit einem Spieler tauschen (swap = Spieler-ID).
 * Nur solange keiner der beiden ein gewertetes Gruppenspiel hat und die K.-o.-Runde nicht begonnen hat.
 */
export function moveInGroups(t: Tournament, results: Map<string, TourResult>, pid: string, to: { group?: number; swap?: string }): { cfg: TourCfg } | { error: string } {
  const v = derive(t, results);
  if (t.cfg.fmt !== 'grp' || !v.groups) return { error: 'Nur bei Gruppen möglich' };
  if (v.matches.some(m => m.stage === 'k' && m.win && !m.bye)) return { error: 'Die K.-o.-Runde hat schon begonnen' };
  const played = (p: string) => v.matches.some(m => m.stage === 'g' && m.win && !m.wo && (m.a === p || m.b === p));
  for (const p of [pid, to.swap].filter(Boolean) as string[]) if (played(p)) return { error: 'Wer schon ein Gruppenspiel gespielt hat, kann nicht mehr wechseln' };
  const G = v.groups.map(g => [...g]), from = G.findIndex(g => g.includes(pid));
  if (to.swap) {
    const tg = G.findIndex(g => g.includes(to.swap!));
    if (tg < 0 || tg === from) return { error: 'Tauschen geht nur mit einem Spieler aus einer anderen Gruppe' };
    G[from][G[from].indexOf(pid)] = to.swap; G[tg][G[tg].indexOf(to.swap)] = pid;
  } else {
    if (to.group == null || to.group === from || !G[to.group]) return { error: 'Ungültige Gruppe' };
    if (G[from].length <= 2) return { error: 'In jeder Gruppe müssen mindestens 2 Spieler bleiben' };
    G[from] = G[from].filter(p => p !== pid); G[to.group].push(pid);
  }
  // pk: Gruppenspiele über das Spielerpaar finden, damit eingetragene Ergebnisse gültig bleiben
  return { cfg: { ...t.cfg, fixed: G, pk: true } };
}

export function derive(t: Tournament, results: Map<string, TourResult>): TourView {
  const c = t.cfg, matches: TMatch[] = [];
  // Zurückgezogen: jedes Spiel (auch schon gespielte) zählt als 0:x verloren
  const wd = new Set(c.withdrawn ?? []);
  type Res = Pick<TMatch, 'la' | 'lb' | 'win' | 'board' | 'wo'>;
  const walkover = (a: string | null, b: string | null, bo: number): Res | null => {
    if (!a || !b || (!wd.has(a) && !wd.has(b))) return null;
    const need = Math.ceil(bo / 2), aw = wd.has(b) && !wd.has(a);
    return { la: aw ? need : 0, lb: aw ? 0 : need, win: aw ? a : b, board: null, wo: true };
  };
  const res = (key: string, a: string | null, b: string | null, bo: number): Res => {
    const w = walkover(a, b, bo);
    if (w) return w;
    const r = results.get(key);
    if (!r) return { la: null, lb: null, win: null, board: null };
    // Ergebnis nur gültig, wenn es zu genau diesen Plätzen gehört (Reihenfolge egal, z. B. nach dem Ausbullen)
    if (r.la != null && r.lb != null && a && b) {
      if (!r.pa || (r.pa === a && r.pb === b)) return { la: r.la, lb: r.lb, win: r.la > r.lb ? a : b, board: null };
      if (r.pa === b && r.pb === a) return { la: r.lb, lb: r.la, win: r.lb > r.la ? a : b, board: null };
    }
    return { la: null, lb: null, win: null, board: r.board };
  };

  // Gruppenspiele werden über das Spielerpaar gefunden, egal unter welchem Schlüssel sie gespeichert sind:
  // So bleiben Ergebnisse gültig, wenn ein nachgetragener Teilnehmer den Spielplan verschiebt.
  const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const byPair = new Map<string, TourResult>();
  for (const r of results.values()) {
    if (!r.key.startsWith('g') || !r.pa || !r.pb) continue;
    const k = pairKey(r.pa, r.pb), o = byPair.get(k);
    if (!o || (o.la == null && r.la != null)) byPair.set(k, r);
  }
  const gres = (key: string, a: string, b: string): Res => {
    const w = walkover(a, b, c.bo.grp);
    if (w) return w;
    const own = results.get(key), pk = pairKey(a, b);
    const cands = [own && (!own.pa || pairKey(own.pa, own.pb!) === pk) ? own : undefined, byPair.get(pk)].filter((x): x is TourResult => !!x);
    const r = cands.find(x => x.la != null && x.lb != null) ?? cands[0];
    if (!r) return { la: null, lb: null, win: null, board: null };
    if (r.la != null && r.lb != null) {
      if (r.pa === b && r.pb === a) return { la: r.lb, lb: r.la, win: r.la > r.lb ? b : a, board: null };
      return { la: r.la, lb: r.lb, win: r.la > r.lb ? a : b, board: null };
    }
    return { la: null, lb: null, win: null, board: r.board };
  };

  let groups: string[][] | null = null;
  let koEntrants: string[] | null = null, lucky: string[] | undefined, koSize: number | undefined;
  const grpOf = new Map<string, number>();
  if (c.fmt === 'ko') koEntrants = t.entrants;
  else {
    groups = c.fixed && c.fmt === 'grp' ? fixedGroups(c.fixed, t.entrants) : groupsOf(c, t.entrants);
    groups.forEach((G, gi) => {
      const L: (string | null)[] = [...G];
      if (L.length % 2) L.push(null);
      const n = L.length;
      for (let r = 0; r < n - 1; r++) {
        for (let i = 0; i < n / 2; i++) {
          const a = L[i], b = L[n - 1 - i];
          if (a && b) { const key = c.pk ? `g:${pairKey(a, b)}` : `g${gi}-${r}-${i}`; matches.push({ key, stage: 'g', g: gi, r, i, a, b, bo: c.bo.grp, ...gres(key, a, b) }); }
        }
        L.splice(1, 0, L.pop()!);
      }
    });
    const allDone = matches.length > 0 && matches.every(m => m.win);
    if (c.fmt === 'grp') {
      groups.forEach((G, gi) => G.forEach(p => grpOf.set(p, gi)));
      const q = qualifiers(c, groups.map((G, gi) => table(matches, G, gi)));
      lucky = q.lucky; koSize = q.size;           // vor Ende der Gruppenphase: Zwischenstand
      if (allDone) koEntrants = q.ko;
    }
    if (allDone && c.fmt === 'liga') return { groups, matches, done: true, champ: table(matches, groups[0], 0)[0].p };
  }

  let champ: string | null = null;
  if (koEntrants) {
    const size = 2 ** Math.ceil(Math.log2(Math.max(2, koEntrants.length))), ord = seedOrder(size), rounds = Math.log2(size);
    const slots = ord.map(s => koEntrants![s - 1] ?? null);
    if (grpOf.size) avoidSameGroup(slots, grpOf);
    let prev: TMatch[] = [];
    for (let r = 0; r < rounds; r++) {
      const cnt = size / 2 ** (r + 1), cur: TMatch[] = [], msize = size / 2 ** r, bo = boForSize(c, msize);
      for (let i = 0; i < cnt; i++) {
        const key = `k${r}-${i}`;
        let a: string | null, b: string | null;
        if (r === 0) { a = slots[2 * i]; b = slots[2 * i + 1]; }
        else { a = prev[2 * i].win; b = prev[2 * i + 1].win; }
        const m: TMatch = { key, stage: 'k', r, i, size: msize, a, b, bo, la: null, lb: null, win: null, board: null };
        if (r === 0 && (!a || !b)) { m.win = a || b; m.bye = true; }
        else Object.assign(m, res(key, a, b, bo));
        cur.push(m);
      }
      matches.push(...cur);
      prev = cur;
    }
    champ = prev[0]?.win ?? null;
  }
  // Boardzuteilung aus den Ergebnissen übernehmen
  for (const m of matches) { const r = results.get(m.key); if (r && !m.win && r.board && (!r.pa || (r.pa === m.a && r.pb === m.b) || (r.pa === m.b && r.pb === m.a))) m.board = r.board; }
  return { groups, matches, done: !!champ, champ, lucky, koSize };
}

export const readyMatches = (v: TourView) => v.matches.filter(m => !m.win && m.a && m.b);
export function freeBoard(v: TourView, boards: number): number | null {
  const used = new Set(readyMatches(v).map(m => m.board).filter(Boolean));
  for (let b = 1; b <= boards; b++) if (!used.has(b)) return b;
  return null;
}

/**
 * Teilnehmer in ein laufendes Turnier nachtragen: hinten an die Setzliste anhängen.
 * Erlaubt, solange dadurch kein schon eingetragenes Ergebnis seine Gültigkeit verliert –
 * also in der Gruppenphase bzw. bei "jeder gegen jeden" (neue Spiele gegen die eigene Gruppe),
 * im K.-o.-System nur auf einen Freilos-Platz, dessen Spieler noch nicht weitergespielt hat.
 * Gibt das neue Turnier zurück oder einen Grund, warum es nicht geht.
 */
export function withEntrant(t: Tournament, results: Map<string, TourResult>, pid: string, partner?: string): { t: Tournament } | { error: string } {
  const inside = new Set([...t.entrants, ...Object.values(t.cfg.pairs ?? {})]);
  if (inside.has(pid) || (partner && inside.has(partner))) return { error: 'Ist schon im Turnier' };
  if (t.cfg.pairs && !partner) return { error: 'Im Doppel braucht es einen Partner' };
  const cfg: TourCfg = { ...t.cfg, pk: true, ...(partner ? { pairs: { ...t.cfg.pairs, [pid]: partner } } : {}) };
  const nt: Tournament = { ...t, cfg, entrants: [...t.entrants, pid] };
  const before = derive(t, results), after = derive(nt, results);
  if (before.done) return { error: 'Das Turnier ist schon beendet' };
  const sig = (m: TMatch) => `${m.stage}|${m.win}|${m.win === m.a ? m.b : m.a}|${Math.max(m.la!, m.lb!)}|${Math.min(m.la!, m.lb!)}`;
  const kept = new Set(after.matches.filter(m => m.win && !m.bye).map(sig));
  if (before.matches.some(m => m.win && !m.bye && !kept.has(sig(m))))
    return { error: t.cfg.fmt === 'ko' ? 'Im K.-o.-System geht das nur, solange ein Freilos frei ist und dessen Spieler noch nicht weitergespielt hat' : 'Die K.-o.-Runde hat schon begonnen' };
  if (!after.matches.some(m => m.a === pid || m.b === pid)) return { error: 'Für den Teilnehmer ist kein Platz im Turnierbaum frei' };
  return { t: nt };
}
