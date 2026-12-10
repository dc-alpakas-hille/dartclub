// Kalender-Abo (iCal): GET /functions/v1/calendar?t=<Vereins-Token>&teams=odl,mkla
// Ohne Anmeldung abrufbar, damit Google/Apple/Outlook-Kalender das Abo regelmäßig aktualisieren können.
import { adminClient } from '../_shared/util.ts';

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Zeilen nach RFC 5545 auf 75 Bytes falten */
function fold(line: string): string {
  const enc = new TextEncoder(), out: string[] = [];
  let cur = '', len = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (len + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; len = 0; }
    cur += ch; len += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

Deno.serve(async req => {
  const u = new URL(req.url), token = u.searchParams.get('t') ?? '';
  const db = adminClient();
  const { data: set } = await db.from('app_settings').select('value').eq('key', 'calendar_token').maybeSingle();
  if (!token || !set || token !== set.value) return new Response('Kalenderadresse ungültig oder abgelaufen', { status: 403 });

  const want = (u.searchParams.get('teams') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const { data: teams } = await db.from('teams').select('id,name,league');
  const since = new Date(Date.now() - 90 * 864e5).toISOString();
  let q = db.from('matches').select('*').gte('starts_at', since).order('starts_at');
  if (want.length) q = q.in('team_id', want);
  const { data: matches, error } = await q;
  if (error) return new Response(error.message, { status: 500 });

  const T = new Map((teams ?? []).map(t => [t.id, t]));
  const now = stamp(new Date());
  const names = want.length ? want.map(id => T.get(id)?.league ?? id).join(', ') : 'alle Mannschaften';
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DC Alpakas Hille//Vereins-App//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc('DC Alpakas Hille – Spiele')}`, `X-WR-CALDESC:${esc('Liga- und Pokalspiele: ' + names + ', dazu Vereinstermine')}`,
    'X-WR-TIMEZONE:Europe/Berlin', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H', 'X-PUBLISHED-TTL:PT6H',
  ];
  for (const m of matches ?? []) {
    const t = T.get(m.team_id), start = new Date(m.starts_at), end = new Date(start.getTime() + 4 * 3600e3);
    const title = `${t?.league ?? ''}: ${m.home ? 'Heim gegen' : 'Auswärts bei'} ${m.opponent}${m.competition !== 'Liga' ? ` (${m.competition})` : ''}`;
    const loc = [m.venue, m.address].filter(Boolean).join(', ');
    lines.push('BEGIN:VEVENT', `UID:${m.id.replace(/[^\w.-]/g, '_')}@dc-alpakas-hille`, `DTSTAMP:${now}`,
      `LAST-MODIFIED:${stamp(new Date(m.updated_at ?? now))}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(title)}`, ...(loc ? [`LOCATION:${esc(loc)}`] : []),
      `DESCRIPTION:${esc(`${t?.name ?? ''} · ${t?.league ?? ''}\nZu- und Absagen in der Vereins-App.`)}`, 'END:VEVENT');
  }
  // Vereinstermine für alle (immer dabei, unabhängig von der Mannschaftsauswahl)
  const { data: evs } = await db.from('club_events').select('*').gte('starts_at', since).order('starts_at');
  for (const e of evs ?? []) {
    const start = new Date(e.starts_at), end = e.ends_at ? new Date(e.ends_at) : new Date(start.getTime() + 2 * 3600e3);
    lines.push('BEGIN:VEVENT', `UID:ev-${e.id}@dc-alpakas-hille`, `DTSTAMP:${now}`, `LAST-MODIFIED:${stamp(new Date(e.updated_at ?? now))}`,
      `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`, `SUMMARY:${esc(e.title)}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []),
      `DESCRIPTION:${esc((e.details ? e.details + '\n\n' : '') + (e.rsvp ? 'Zu- und Absagen in der Vereins-App.' : 'DC Alpakas Hille'))}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="dc-alpakas-hille.ics"', 'Cache-Control': 'max-age=900' },
  });
});
