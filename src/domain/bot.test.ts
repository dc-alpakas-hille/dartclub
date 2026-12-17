import { describe, expect, it } from 'vitest';
import { aimFor, botVisit, isBot, botId, botName } from './bot';
import { parseDart } from './darts';

let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function avg(level: number, legs = 400) {
  let pts = 0, darts = 0;
  for (let l = 0; l < legs; l++) {
    let r = 501;
    for (let k = 0; k < 200 && r > 0; k++) {
      const ds = botVisit(r, true, level, rnd);
      let cur = r, ok = true;
      for (const d of ds) { const p = parseDart(d); const nr = cur - p.v; if (nr === 0 && p.m === 2) { cur = 0; break; } if (nr < 2) { ok = false; break; } cur = nr; }
      pts += ok ? r - cur : 0; darts += cur === 0 ? ds.length : 3; r = ok ? cur : r;
    }
  }
  return (pts / darts) * 3;
}

describe('Computergegner', () => {
  it('trifft ungefähr seinen Durchschnitt', () => {
    for (const L of [30, 45, 65, 80]) expect(Math.abs(avg(L) - L)).toBeLessThan(L * 0.15);
    expect(avg(80)).toBeGreaterThan(avg(50));
  });
  it('zielt sinnvoll', () => {
    expect(aimFor(501, true)).toBe('T20');
    expect(aimFor(40, true)).toBe('D20');
    expect(aimFor(50, true)).toBe('D25');
    expect(aimFor(170, true)).toBe('T20');
    expect(aimFor(18, false)).toBe('S18');
  });
  it('hört bei Check oder Überwerfen auf', () => {
    for (let i = 0; i < 200; i++) {
      const ds = botVisit(32, true, 80, rnd);
      expect(ds.length).toBeGreaterThan(0); expect(ds.length).toBeLessThanOrEqual(3);
    }
  });
  it('Namen und IDs', () => {
    expect(isBot(botId(60, 2))).toBe(true);
    expect(isBot('a1b2')).toBe(false);
    expect(botName(botId(60))).toBe('Computer Ø 60');
    expect(botName(botId(60, 2))).toBe('Computer Ø 60 (2)');
  });
});
