import { describe, expect, it } from 'vitest';
import { checkLineup, checkTeam, levelOf, systemOf, usage, type RuleCtx, type RMatch } from './rules';

const teams = [
  { id: 'odl', league: 'ODL Division 1', sort: 1 },
  { id: 'mkla', league: 'MKL A Liga', sort: 2 },
  { id: 'mklb', league: 'MKL B Liga', sort: 3 },
  { id: 'mklc', league: 'MKL C Liga', sort: 4 },
];
const series = (teamId: string, n: number): RMatch[] => Array.from({ length: n }, (_, i) => ({ id: `${teamId}-${i + 1}`, teamId, date: `2027-${String(1 + Math.floor(i / 2)).padStart(2, '0')}-${i % 2 ? 20 : 10}`, competition: 'Liga' }));
const base = (): RuleCtx => ({
  teams,
  members: { odl: ['o1', 'o2', 'o3'], mkla: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'], mklb: ['b1', 'b2'], mklc: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] },
  matches: [...series('odl', 10), ...series('mkla', 10), ...series('mklb', 10), ...series('mklc', 10)],
  appearances: [],
});
const nm = (p: string) => p.toUpperCase();
const rules = (xs: { rule: string; level: string }[]) => xs.filter(x => x.level !== 'info').map(x => x.rule);

describe('Regelwerk', () => {
  it('erkennt Ligasystem und Klasse', () => {
    expect(systemOf('MKL C Liga')).toBe('mkl');
    expect(systemOf('Mühlenkreisliga B')).toBe('mkl');
    expect(systemOf('ODL Division 1')).toBe('odl');
    expect(levelOf('MKL A Liga')).toBe(1);
    expect(levelOf('Mühlenkreisliga C')).toBe(3);
  });
  it('MKL: Aushelfen nach oben und eine Stufe nach unten erlaubt, zwei Stufen nicht', () => {
    const c = base();
    expect(rules(checkLineup(c, 'mkla-2', ['a1', 'a2', 'a3', 'c1'], nm))).toEqual([]);          // C hilft in A: nach oben
    expect(rules(checkLineup(c, 'mklb-2', ['b1', 'b2', 'a1'], nm))).toEqual([]);                // A hilft in B: nächstniedrige
    expect(rules(checkLineup(c, 'mklc-2', ['c1', 'c2', 'a1'], nm))).toEqual(['MKL 1.4.4']);     // A hilft in C: zwei Stufen
  });
  it('MKL: höchstens eine Aushilfe und keine an den letzten drei Spieltagen', () => {
    const c = base();
    expect(rules(checkLineup(c, 'mkla-3', ['a1', 'c1', 'c2'], nm))).toEqual(['MKL 1.4.4']);
    expect(rules(checkLineup(c, 'mkla-8', ['a1', 'c1'], nm))).toEqual(['MKL 1.4.4']);
    expect(rules(checkLineup(c, 'mkla-7', ['a1', 'c1'], nm))).toEqual([]);
    expect(checkLineup(c, 'mkla-7', ['a1', 'c1'], nm).some(i => i.level === 'info')).toBe(true);
  });
  it('MKL 1.4.3: nicht mehr Einsätze als Spieltage der Stammstaffel', () => {
    const c = base();
    c.appearances = [...series('mklc', 10).slice(0, 9), ...series('mkla', 1)].map(m => ({ playerId: 'c1', teamId: m.teamId, matchId: m.id, date: m.date, planned: false }));
    expect(rules(checkLineup(c, 'mklc-10', ['c1'], nm))).toEqual(['MKL 1.4.3']);
    c.appearances = c.appearances.slice(0, 8);
    expect(checkLineup(c, 'mklc-10', ['c1'], nm).map(i => i.level)).toEqual([]);
  });
  it('nicht gemeldete Spieler und Absagen', () => {
    const c = base();
    expect(rules(checkLineup(c, 'mkla-1', ['a1', 'x9'], nm))).toEqual(['MKL 1.4.8']);
    expect(rules(checkLineup(c, 'mkla-1', ['a1'], nm, ['a1']))).toEqual(['Zusage']);
  });
  it('ODL: 3 bis 9 Spieler, Aushelfen einmal pro Halbserie', () => {
    const c = base();
    c.teams = [...teams, { id: 'odl2', league: 'ODL Division 3', sort: 5 }];
    c.members.odl2 = ['p1', 'p2', 'p3'];
    c.matches = [...c.matches, ...series('odl2', 10)];
    expect(rules(checkLineup(c, 'odl-1', ['o1', 'o2'], nm))).toEqual(['ODL §5']);
    expect(rules(checkLineup(c, 'odl2-2', ['p1', 'p2', 'o1'], nm))).toEqual([]);
    c.appearances = [{ playerId: 'o1', teamId: 'odl2', matchId: 'odl2-2', date: '2027-01-20', planned: false }];
    expect(rules(checkLineup(c, 'odl2-4', ['p1', 'p2', 'o1'], nm))).toEqual(['ODL §1']);     // gleiche Hinrunde
    expect(rules(checkLineup(c, 'odl2-7', ['p1', 'p2', 'o1'], nm))).toEqual([]);              // Rückrunde
    expect(usage(c, 'odl').find(r => r.playerId === 'o1')?.halves).toEqual([1, 0]);
  });
  it('Pokal wird nicht nach Ligaregeln geprüft; Kadergröße MKL', () => {
    const c = base();
    c.matches.push({ id: 'pokal', teamId: 'mklc', date: '2027-03-01', competition: 'Pokal' });
    expect(rules(checkLineup(c, 'pokal', ['c1', 'a1', 'a2'], nm))).toEqual([]);
    expect(checkTeam(c, 'mklb').map(i => i.rule)).toEqual(['MKL 1.3.1']);
    expect(checkTeam(c, 'mkla')).toEqual([]);
  });
});
