import { describe, expect, it } from 'vitest';
import { findPlayer, sameName } from '../../supabase/functions/_shared/names';

describe('Namen aus 3K', () => {
  const by = new Map([['max muster', 'a'], ['max muster 2', 'b'], ['eva test (p)', 'c']]);
  it('findet Spieler auch mit angehängter Ziffer, der genaue Name geht vor', () => {
    expect(['Max Muster ', 'Max  Muster 1', 'Max Muster1', 'Max Muster 2', 'Eva Test (P)', 'Unbekannt 1'].map(n => findPlayer(by, n))).toEqual(['a', 'a', 'a', 'b', 'c', undefined]);
  });
  it('erkennt gleiche Paarungen', () => {
    expect(sameName('Eva Test & Max Muster 1', 'max muster & Eva Test')).toBe(true);
    expect(sameName('Eva Test', 'Max Muster')).toBe(false);
  });
});
