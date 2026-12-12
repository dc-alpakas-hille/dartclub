/**
 * Netz-Hilfen für den Turnierbetrieb mit wackligem WLAN.
 */

export type ErrKind = 'retry' | 'auth' | 'fail';

/**
 * Was tun, wenn eine Änderung nicht hochgeladen werden konnte?
 * - 'retry': Netz weg, Zeitüberschreitung oder Server gerade gestört → später nochmal
 * - 'auth':  Anmeldung abgelaufen → Anmeldung erneuern, dann nochmal
 * - 'fail':  Server lehnt die Änderung ab (z. B. Anmeldung zum Turnier schon geschlossen)
 * status 0 oder fehlend heißt: Anfrage kam nie an.
 */
export function classify(status: number | null | undefined, err: { code?: string; message?: string } | null): ErrKind {
  const code = err?.code ?? '';
  if (/^PGRST30[123]$/.test(code) || status === 401) return 'auth';
  if (!status) return 'retry';
  if (status === 408 || status === 425 || status === 429 || status >= 500) return 'retry';
  return 'fail';
}

/** Wartezeit bis zum nächsten Versuch: 3 s, 6 s, 12 s … höchstens 60 s */
export const backoff = (n: number) => Math.min(60_000, 3000 * 2 ** Math.max(0, n - 1));

/**
 * fetch mit Zeitlimit: Bei schlechtem WLAN hängen Anfragen sonst minutenlang,
 * und solange wartet auch alles, was danach hochgeladen werden soll.
 */
export function fetchWithTimeout(ms: number, base: typeof fetch = (...a) => fetch(...a)): typeof fetch {
  return (input, init) => {
    if (init?.signal) return base(input, init);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(new DOMException('Zeitüberschreitung', 'TimeoutError')), ms);
    return base(input, { ...init, signal: ctl.signal }).finally(() => clearTimeout(t));
  };
}
