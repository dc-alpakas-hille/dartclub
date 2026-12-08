import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/** Erster Schlüssel aus SUPABASE_SECRET_KEYS / SUPABASE_PUBLISHABLE_KEYS (neue Schlüssel), sonst der Legacy-Schlüssel */
function projectKey(jsonVar: string, legacyVar: string): string {
  try {
    const all = JSON.parse(Deno.env.get(jsonVar) ?? '{}') as Record<string, string>;
    const k = all.default ?? Object.values(all)[0];
    if (k) return k;
  } catch { /* nicht gesetzt */ }
  const legacy = Deno.env.get(legacyVar);
  if (!legacy) throw new Error(`Kein Schlüssel in ${jsonVar} oder ${legacyVar}`);
  return legacy;
}
export const secretKey = () => projectKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
export const publishableKey = () => projectKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');

export const adminClient = (): SupabaseClient =>
  createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });

/** Legt bei Bedarf einen Auth-Benutzer an und liefert einen Einmal-Token für verifyOtp. */
export async function sessionToken(admin: SupabaseClient, email: string, existing: string | null) {
  let uid = existing;
  if (!uid) {
    const { data, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (error) throw error;
    uid = data.user.id;
  }
  const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (error) throw error;
  return { uid, token_hash: data.properties.hashed_token };
}
