import { describe, expect, it } from 'vitest';
import { backoff, classify, fetchWithTimeout } from './net';

describe('classify', () => {
  it('kein Netz / Zeitüberschreitung → später nochmal', () => {
    expect(classify(0, { code: '', message: 'TypeError: Failed to fetch' })).toBe('retry');
    expect(classify(undefined, { message: 'TimeoutError: Zeitüberschreitung' })).toBe('retry');
  });
  it('Server gestört → später nochmal', () => {
    for (const s of [500, 502, 503, 504, 520, 408, 429]) expect(classify(s, { message: '<html>' })).toBe('retry');
  });
  it('Anmeldung abgelaufen → erneuern', () => {
    expect(classify(401, { code: 'PGRST301', message: 'JWT expired' })).toBe('auth');
    expect(classify(401, { code: '42501', message: 'nicht angemeldet' })).toBe('auth');
    expect(classify(0, { code: 'PGRST303', message: 'JWT expired' })).toBe('auth');
  });
  it('Server lehnt ab → endgültig', () => {
    expect(classify(400, { code: 'P0001', message: 'Anmeldung geschlossen' })).toBe('fail');
    expect(classify(403, { code: '42501', message: 'row-level security' })).toBe('fail');
    expect(classify(409, { code: '23505', message: 'duplicate key' })).toBe('fail');
  });
});

describe('backoff', () => {
  it('wächst und ist gedeckelt', () => {
    expect(backoff(1)).toBe(3000);
    expect(backoff(2)).toBe(6000);
    expect(backoff(10)).toBe(60000);
  });
});

describe('fetchWithTimeout', () => {
  it('bricht hängende Anfragen ab', async () => {
    const hang: typeof fetch = (_i, init) => new Promise((_, rej) => init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason)));
    await expect(fetchWithTimeout(20, hang)('x')).rejects.toMatchObject({ name: 'TimeoutError' });
  });
  it('lässt eigene Abbruch-Signale in Ruhe', async () => {
    const ctl = new AbortController();
    let seen: AbortSignal | undefined;
    await fetchWithTimeout(20, async (_i, init) => { seen = init!.signal!; return new Response('ok'); })('x', { signal: ctl.signal });
    expect(seen).toBe(ctl.signal);
  });
});
