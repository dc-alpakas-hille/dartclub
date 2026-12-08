// Richtet ein Vereinsgerät (Tablet im Vereinsheim) ein. Nur für angemeldete Admins.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { adminClient, cors, json, sessionToken } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const caller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } }, auth: { persistSession: false },
    });
    const { data: isAdmin } = await caller.rpc('is_admin');
    if (!isAdmin) return json({ error: 'Nur Admins können Vereinsgeräte einrichten' }, 403);
    const { data: me } = await caller.rpc('current_player');

    const { name } = await req.json();
    const label = typeof name === 'string' && name.trim() ? name.trim().slice(0, 60) : 'Vereinsgerät';
    const admin = adminClient();
    const id = crypto.randomUUID();
    const { uid, token_hash } = await sessionToken(admin, `d-${id}@devices.dartclub.invalid`, null);
    const { error } = await admin.from('devices').insert({ id, name: label, auth_user: uid, created_by: me });
    if (error) return json({ error: error.message }, 500);
    return json({ token_hash });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
