import type { Recog } from '../domain/board';

/** Erkennungsquote des Boards, je Tag gezählt. Nur auf diesem Gerät, weil sie zu dessen Kameras gehört. */
const KEY = 'dartclub.board.recog';
let days: Record<string, [n: number, bad: number]> = {};
try { days = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { /* neu anfangen */ }

const day = () => { const d = new Date(), z = (x: number) => String(x).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };

/** sign = -1: Aufnahme wurde zurückgenommen */
export function addRecog(r: Recog, sign: 1 | -1 = 1) {
  const k = day(), [n, bad] = days[k] ?? [0, 0];
  days[k] = [n + sign * r.n, bad + sign * r.bad];
  try { localStorage.setItem(KEY, JSON.stringify(days)); } catch { /* gilt nur für diese Sitzung */ }
}

export function recogStat(): { all: Recog; today: Recog; since: string } {
  const all = { n: 0, bad: 0 };
  for (const [n, bad] of Object.values(days)) { all.n += n; all.bad += bad; }
  const [n, bad] = days[day()] ?? [0, 0];
  return { all, today: { n, bad }, since: Object.keys(days).sort()[0] ?? day() };
}
