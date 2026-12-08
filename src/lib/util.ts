export const pad = (n: number) => String(n).padStart(2, '0');
export const fmt = (n: number, d = 1) =>
  Number.isFinite(n) ? n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d }) : '–';

/** Lokales Datum YYYY-MM-DD (nie toISOString, das wäre UTC) */
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseYmd = (s: string) => { const [a, b, c] = s.split('-').map(Number); return new Date(a, b - 1, c); };
export const addDays = (s: string, n: number) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };

export const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const dShort = (s: string) => { const d = parseYmd(s); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`; };
export const dLong = (s: string) => { const d = parseYmd(s); return `${WD[d.getDay()]}, ${dShort(s)}${d.getFullYear()}`; };
export const hm = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

export const uuid = () => crypto.randomUUID();

export function debounce<T extends (...a: any[]) => void>(f: T, ms: number) {
  let t: ReturnType<typeof setTimeout> | undefined;
  return (...a: Parameters<T>) => { clearTimeout(t); t = setTimeout(() => f(...a), ms); };
}
