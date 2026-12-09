// Liest aus einem 3K-Portal-Link (…/frontend/events/<Veranstalter>/event/<Liga>/participants/<Mannschaft>)
// die Kennungen heraus, sucht den passenden 3K-Server und liefert Mannschafts- und Liganame zur Kontrolle.
// Nur für Admins.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { adminClient, cors, json, publishableKey } from '../_shared/util.ts';

type Any = Record<string, any>;

async function get(url: string): Promise<Any | null> {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12_000);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json', Origin: 'https://portal.3k-darts.com', Referer: 'https://portal.3k-darts.com/' } });
    return r.ok ? await r.json() : null;
  } catch { return null; } finally { clearTimeout(timer); }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, publishableKey(), {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } }, auth: { persistSession: false },
    });
    const { data: who } = await caller.rpc('whoami');
    if (!who?.admin) return json({ error: 'Nur für Admins' }, 403);

    const { url } = await req.json().catch(() => ({}));
    const m = String(url ?? '').match(/events\/(\d+)\/event\/(\d+)(?:\/participants?\/(\d+))?/);
    if (!m) return json({ error: 'Das sieht nicht wie ein 3K-Link aus. Gebraucht wird die Seite eurer Mannschaft, z. B. …/frontend/events/6/event/14949/participants/217330' }, 400);
    const org = Number(m[1]), event = Number(m[2]), participant = m[3] ? Number(m[3]) : null;
    if (!participant) return json({ error: 'Im Link fehlt die Mannschaft. Bitte bei 3K die Seite eurer Mannschaft öffnen (Teilnehmer → euer Team) und diesen Link kopieren.' }, 400);

    // Server: zuerst der, den eine Mannschaft mit demselben Veranstalter schon nutzt, dann der Reihe nach probieren
    const { data: known } = await adminClient().from('teams').select('threek_org, threek_backend').eq('threek_org', org).not('threek_backend', 'is', null).limit(1);
    const cands = [...new Set([...(known ?? []).map(k => k.threek_backend as string), ...Array.from({ length: 9 }, (_, i) => `backend${i + 1}.3k-darts.com/2k-backend${i + 1}`)])];
    for (const b of cands) {
      const p = await get(`https://${b}/api/v1/frontend/participant/${participant}`);
      if (!p?.participant) continue;
      const ms: Any[] = p.matches ?? [];
      const ev = p.participant?.event?.id ?? p.participant?.teamSeason?.event?.id ?? null;
      if (ev && Number(ev) !== event) continue;
      const evInfo = await get(`https://${b}/api/v1/frontend/event/${event}`);
      const league = evInfo?.name ?? evInfo?.event?.name ?? p.participant?.event?.name ?? null;
      const members = (p.participant?.teamSeason?.teamMembers ?? []).length;
      return json({ backend: b, org, event, participant, team: (p.participant?.displayName ?? '').trim(), league, members, matches: ms.length });
    }
    return json({ error: 'Bei 3K wurde diese Mannschaft nicht gefunden. Stimmt der Link?' }, 404);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
