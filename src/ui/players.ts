import { S, active, createGuest, player, verifyPin } from '../data/store';
import { U, pinPad, prompt, toast } from './core';

/** Spieler für ein Spiel bestätigen: eigener Spieler und Gäste ohne PIN, alle anderen mit PIN. */
export async function confirmPlayer(pid: string): Promise<boolean> {
  const p = player(pid);
  if (!p) return false;
  const ok: Set<string> = (U.pinOk ??= new Set<string>());
  if (p.kind === 'gast' || pid === S.who?.player || ok.has(pid)) return true;
  if (!navigator.onLine) { toast(`${p.name} ohne PIN-Prüfung übernommen (offline)`); return true; }
  const pin = await pinPad(`PIN für ${p.name}`);
  if (!pin) return false;
  try {
    if (await verifyPin(pid, pin)) { ok.add(pid); return true; }
    toast('PIN falsch');
  } catch (e) { toast((e as Error).message); }
  return false;
}

export async function addGuest(): Promise<string | null> {
  const n = await prompt('Gast hinzufügen', 'Gäste spielen nur heute mit. Ihre Statistik wird am nächsten Tag gelöscht, außer ein Admin übernimmt sie als Vereinsmitglied.', 'Name, z. B. Tom');
  if (!n) return null;
  if (active().some(p => p.name.toLowerCase() === n.toLowerCase())) { toast('Den Namen gibt es heute schon'); return null; }
  const id = createGuest(n);
  toast(`${n} spielt heute als Gast mit`);
  return id;
}
