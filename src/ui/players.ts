import { active, createGuest } from '../data/store';
import { prompt, toast } from './core';

export async function addGuest(): Promise<string | null> {
  const n = await prompt('Gast hinzufügen', 'Gäste spielen nur heute mit. Ihre Statistik wird am nächsten Tag gelöscht, außer ein Admin übernimmt sie als Vereinsmitglied.', 'Name, z. B. Tom');
  if (!n) return null;
  if (active().some(p => p.name.toLowerCase() === n.toLowerCase())) { toast(`${n} gibt es heute schon`); return null; }
  const id = createGuest(n);
  toast(`${n} spielt heute als Gast mit`);
  return id;
}
