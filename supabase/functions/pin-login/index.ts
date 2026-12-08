// Anmeldung mit Spieler und PIN. Prüft Vereinscode und PIN (mit Sperre nach Fehlversuchen)
// und gibt einen Einmal-Token zurück, den die App per verifyOtp in eine Sitzung tauscht.
import { adminClient, cors, json, sessionToken } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { player_id, pin, code } = await req.json();
    if (typeof player_id !== 'string' || typeof pin !== 'string') return json({ error: 'Ungültige Anfrage' }, 400);
    const admin = adminClient();

    const { data: setting, error: se } = await admin.from('app_settings').select('value').eq('key', 'club_code').single();
    if (se) return json({ error: 'Serverfehler beim Prüfen des Vereinscodes: ' + se.message }, 500);
    if (String(setting?.value ?? '').trim() !== String(code ?? '').trim()) return json({ error: 'Vereinscode falsch' }, 403);

    const { data: ok, error } = await admin.rpc('check_pin', { p_player: player_id, p_pin: pin });
    if (error) return json({ error: error.message }, 429);
    if (!ok) return json({ error: 'PIN falsch' }, 401);

    const { data: p, error: pe } = await admin.from('players').select('id, auth_user').eq('id', player_id).single();
    if (pe || !p) return json({ error: 'Spieler nicht gefunden' }, 404);

    const { uid, token_hash } = await sessionToken(admin, `p-${p.id}@users.dartclub.invalid`, p.auth_user);
    if (!p.auth_user) await admin.from('players').update({ auth_user: uid }).eq('id', p.id);
    return json({ token_hash });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
