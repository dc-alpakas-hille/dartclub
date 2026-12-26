import type { Recog } from '../domain/board';
import { debounce, today, uuid } from '../lib/util';
import { S } from './store';
import { sb } from './supabase';

/**
 * Erkennungsquote des Boards, je Tag gezählt. Gezählt wird auf dem Gerät und dauerhaft im eigenen Konto gesichert
 * (Tabelle board_recog, eine Zeile je Browser und Tag). Klappt das Sichern nicht, bleibt der Stand hier und wird später gesendet;
 * das Zählen im Spiel wartet nie darauf.
 */
const KEY = 'dartclub.board.recog';
type Day = [n: number, bad: number];
interface Store {
  /** Kennung dieses Browsers: Nach dem Löschen der Browserdaten zählt er unter einer neuen weiter, das Alte bleibt im Konto */
  rig: string;
  days: Record<string, Day>;
  /** zuletzt gesicherter Stand je Tag */
  sent: Record<string, string>;
  /** Tage anderer Geräte bzw. früherer Kennungen aus dem Konto */
  other: Record<string, Day>;
}

let st: Store | null = null, stKey = '';
function store(): Store {
  const key = `${KEY}.${S.who?.player ?? S.who?.device ?? ''}`;
  if (st && key === stKey) return st;
  const s: Store = { rig: uuid(), days: {}, sent: {}, other: {} };
  try {
    Object.assign(s, JSON.parse(localStorage.getItem(key) ?? '{}'));
    // Stand der ersten Fassung (ohne Konto) einmalig übernehmen
    const old = S.who && localStorage.getItem(KEY);
    if (old) { for (const [d, x] of Object.entries(JSON.parse(old) as Record<string, Day>)) s.days[d] = plus(s.days[d], x); localStorage.removeItem(KEY); }
  } catch { /* neu anfangen */ }
  st = s; stKey = key; save();
  return s;
}
const save = () => { try { localStorage.setItem(stKey, JSON.stringify(st)); } catch { /* gilt nur für diese Sitzung */ } };
const plus = (a: Day | undefined, b: Day): Day => [(a?.[0] ?? 0) + b[0], (a?.[1] ?? 0) + b[1]];

/** sign = -1: Aufnahme wurde zurückgenommen (nach Mitternacht vom Vortag abziehen) */
export function addRecog(r: Recog, sign: 1 | -1 = 1) {
  if (!r.n) return;
  const s = store();
  const day = sign === 1 ? today() : Object.keys(s.days).sort().reverse().find(d => s.days[d][1] >= r.bad && s.days[d][0] - s.days[d][1] >= r.n - r.bad);
  if (!day) return;
  s.days[day] = plus(s.days[day], [sign * r.n, sign * r.bad]);
  save(); later();
}

export function recogStat(): { all: Recog; today: Recog; since: string } {
  const s = store(), all = { n: 0, bad: 0 }, now = { n: 0, bad: 0 }, t = today(), used: string[] = [];
  for (const days of [s.days, s.other]) for (const [d, [n, bad]] of Object.entries(days)) {
    if (!n) continue;
    all.n += n; all.bad += bad; used.push(d);
    if (d === t) { now.n += n; now.bad += bad; }
  }
  return { all, today: now, since: used.sort()[0] ?? t };
}

/** Geänderte Tage ins Konto schreiben. Es geht immer der ganze Tagesstand raus, doppelt senden schadet also nicht. */
async function push() {
  if (!S.who || !navigator.onLine) return;
  const s = store();
  for (const [day, [n, bad]] of Object.entries(s.days)) {
    const v = `${n}/${bad}`;
    if (s.sent[day] === v) continue;
    const { error } = await sb.from('board_recog').upsert({ rig: s.rig, day, n, bad }, { onConflict: 'account,rig,day' });
    if (error || s !== st) return;
    s.sent[day] = v; save();
  }
}
const later = debounce(() => { push().catch(() => {}); }, 3000);

/** Beim Laden: Ausstehendes sichern, dann holen, was andere Geräte gezählt haben */
export async function syncRecog() {
  if (!S.who) return;
  const s = store();
  await push();
  const other: Record<string, Day> = {};
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from('board_recog').select('rig,day,n,bad').order('day').order('rig').range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) if (r.rig !== s.rig) other[r.day] = plus(other[r.day], [r.n, r.bad]);
    if ((data?.length ?? 0) < 1000) break;
  }
  if (s === st) { s.other = other; save(); }
}
