import { createClient } from '@supabase/supabase-js';
import { fetchWithTimeout } from '../lib/net';

// Versehentliche Leerzeichen/Zeilenumbrüche aus kopierten Werten entfernen
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim().replace(/\/+$/, '');
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.replace(/\s+/g, '');

export const configured = !!(url && key);
export const sb = createClient(url || 'http://localhost', key || 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'dartclub.auth' },
  // Schlechtes WLAN: Anfragen nach 25 s abbrechen und später wiederholen, statt ewig zu hängen
  global: { fetch: fetchWithTimeout(25_000) },
});
export const anonKey = key ?? '';
/** Öffentliche Adresse einer Edge Function (z. B. Kalender-Abo) */
export const functionUrl = (name: string) => `${url}/functions/v1/${name}`;

/** Edge Function aufrufen, Antwort als JSON */
export async function invoke(name: string, body: unknown, token = anonKey): Promise<{ ok: boolean; status: number; json: any }> {
  const r = await fetch(`${url}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return { ok: r.ok, status: r.status, json: await r.json().catch(() => ({})) };
}
