import { anonKey, invoke, sb } from './supabase';
import { S, clearLocal, emit, type Who } from './store';

const CODE_KEY = 'dartclub.code';
export const clubCode = () => { try { return localStorage.getItem(CODE_KEY) ?? ''; } catch { return ''; } };
export const setClubCode = (c: string) => { try { localStorage.setItem(CODE_KEY, c); } catch { /* egal */ } };

export async function loginNames(code: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await sb.rpc('login_names', { p_code: code });
  if (error) throw new Error(error.message);
  return data ?? [];
}

async function callFunction(name: string, body: unknown, token = anonKey) {
  const { ok, status, json: j } = await invoke(name, body, token);
  if (!ok || !j.token_hash) throw new Error(j.error || `Fehler ${status}`);
  const { error } = await sb.auth.verifyOtp({ token_hash: j.token_hash, type: 'email' });
  if (error) throw new Error(error.message);
}

export async function pinLogin(playerId: string, pin: string) {
  await callFunction('pin-login', { player_id: playerId, pin, code: clubCode() });
}

/** Admin richtet dieses Gerät als Vereinsgerät ein (Sitzung wechselt auf das Gerät). */
export async function registerDevice(name: string) {
  const { data } = await sb.auth.getSession();
  if (!data.session) throw new Error('Nicht angemeldet');
  await callFunction('device-register', { name }, data.session.access_token);
}

export async function whoami(): Promise<Who | null> {
  const { data: s } = await sb.auth.getSession();
  if (!s.session) return null;
  const { data, error } = await sb.rpc('whoami');
  if (error) {
    if (/fetch|network/i.test(error.message)) return S.who; // offline: letzte Rolle behalten
    return null;
  }
  const w = data as Who;
  return w.player || w.device ? w : null;
}

export async function logout() {
  await sb.auth.signOut().catch(() => {});
  await clearLocal();
  S.who = null; S.cur = null; S.games = []; S.players = []; S.matches = []; S.rsvps = {}; S.tournaments = []; S.results = {};
  emit();
}
