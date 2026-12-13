import type { ExtVisit, ExtVisits } from '../data/store';

/**
 * Aufnahmen je Leg aus einer 3K-Antwort (…/match/{id}/statistics), wie im Abgleich (sync-3k):
 * LEG-Zeilen der Paarung bzw. des Spielers, statisticThrows nach indexInLeg.
 */
type Any = Record<string, any>;
const nm = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ');
export const sameName = (a: unknown, b: unknown) => {
  const k = (x: unknown) => nm(x).toLowerCase().split(' & ').map(y => y.trim()).sort().join(' & ');
  return k(a) === k(b);
};
function legRows(rows: Any[]) {
  const no = (r: Any) => Number(r.legIndex ?? r.legNr ?? NaN), set = (r: Any) => Number(r.setIndex ?? 0) || 0;
  return rows.filter(r => r.type === 'LEG').map((r, i) => ({ r, i }))
    .sort((a, b) => (set(a.r) - set(b.r)) || (no(a.r) - no(b.r)) || a.i - b.i).map(x => x.r);
}
const dart = (v: number, m: number) => (!m ? '–' : v === 25 ? (m === 2 ? 'Bull' : '25') : `${m === 3 ? 'T' : m === 2 ? 'D' : 'S'}${v}`);
function legsOf(rows: Any[]): ExtVisit[][] {
  return legRows(rows).map(r => (Array.isArray(r.statisticThrows) ? [...r.statisticThrows] : [])
    .sort((a: Any, b: Any) => (Number(a.indexInLeg) || 0) - (Number(b.indexInLeg) || 0))
    .map((t: Any) => {
      const ds = [1, 2, 3].map(k => [Number(t[`dart${k}`]) || 0, Number(t[`multiplicator${k}`]) || 0]);
      const n = Number(t.numberOfDarts) || 3;
      return { p: Number(t.total) || 0, n, ...(ds.some(([v, m]) => v && m) ? { t: ds.slice(0, n).map(([v, m]) => dart(v, m)) } : {}) };
    }));
}
export function visits3k(json: Any, names: string, opponent: string): ExtVisits | null {
  const all: Any[] = json?.statistics ?? [];
  const s = legsOf(all.filter(r => sameName(r.displayName, names))), o = legsOf(all.filter(r => sameName(r.displayName, opponent)));
  return s.some(l => l.length) ? { s, ...(o.some(l => l.length) ? { o } : {}) } : null;
}
