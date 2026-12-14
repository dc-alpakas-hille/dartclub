import { describe, expect, it } from 'vitest';
import { drawOrder, nextOrder, startWith } from './order';

describe('Anwurf / Wurfreihenfolge', () => {
  it('startWith dreht die Runde, Reihenfolge bleibt', () => {
    expect(startWith(['a', 'b', 'c', 'd'], 'c')).toEqual(['c', 'd', 'a', 'b']);
    expect(startWith(['a', 'b'], 'a')).toEqual(['a', 'b']);
    expect(startWith(['a', 'b'], 'x')).toEqual(['a', 'b']);
  });
  it('nextOrder: im Folgespiel fängt der Nächste an', () => {
    expect(nextOrder(['a', 'b'])).toEqual(['b', 'a']);
    expect(nextOrder(['a', 'b', 'c', 'd'])).toEqual(['b', 'c', 'd', 'a']);
    expect(nextOrder(['a'])).toEqual(['a']);
  });
  it('drawOrder mischt alle Spieler, keiner geht verloren', () => {
    const r = drawOrder(['a', 'b', 'c', 'd'], () => 0);
    expect([...r].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(r).toEqual(['b', 'c', 'd', 'a']);
  });
  it('drawOrder: bei vier Spielern kann jeder anfangen', () => {
    const seen = new Set<string>();
    let x = 0.123;
    const rnd = () => (x = (x * 9301 + 0.49297) % 1);
    for (let i = 0; i < 200; i++) seen.add(drawOrder(['a', 'b', 'c', 'd'], rnd)[0]);
    expect(seen.size).toBe(4);
  });
});
