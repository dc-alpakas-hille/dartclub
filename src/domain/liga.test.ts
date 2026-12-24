import { describe, expect, it } from 'vitest';
import { ligaGamesOf } from './liga';

const g = (id: string, matchId: number | null, x: object = {}) => ({ id, matchId, date: '2026-12-01', kind: 'einzel' as 'einzel' | 'doppel', players: ['p0'], label: 'Spieltag 8 · gegen A', ...x });
const row = { id: '3k:77:p0', playerId: 'p0', date: '2026-12-01', label: 'Spieltag 8 · gegen A' };
const ids = (l: { id: string }[]) => l.map(x => x.id);

describe('Einzel zu einem Ligaeintrag', () => {
  it('findet alle eigenen Einzel des Spieltags, keine Doppel und keine fremden Spiele', () => {
    expect(ids(ligaGamesOf(row, [g('a', 77), g('b', 77), g('c', 77, { kind: 'doppel' }), g('d', 77, { players: ['p1'] }), g('e', 78)]))).toEqual(['a', 'b']);
  });
  it('nimmt nach dem Zusammenführen von Spielern den aktuellen Spieler, nicht den aus der ID', () => {
    expect(ids(ligaGamesOf({ ...row, id: '3k:77:alt' }, [g('a', 77)]))).toEqual(['a']);
  });
  it('ohne Spieltag-Nummer zählen Datum und Bezeichnung', () => {
    expect(ids(ligaGamesOf(row, [g('a', null), g('b', null, { label: 'Spieltag 9 · bei B' }), g('c', null, { date: '2026-11-01' })]))).toEqual(['a']);
  });
  it('liefert nichts, wenn 3K keine einzelnen Spiele hat', () => { expect(ligaGamesOf(row, [])).toEqual([]); });
});
