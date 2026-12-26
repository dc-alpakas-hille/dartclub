/**
 * Ansage der Aufnahme mit fertigen Aufnahmen (public/ansage: 0–180 und „Überworfen“, Englisch in public/ansage/en).
 * Bewusst nicht über die Sprachausgabe des Browsers: unter Linux fehlen dort oft deutsche Stimmen.
 * Deutsch: erzeugt mit Piper, Stimme de_DE-thorsten-medium (CC0). Die 10 heißt „zehn Punkte“, einzeln war sie schlecht zu verstehen.
 * Englisch: erzeugt mit Chatterbox Multilingual (MIT), Standardstimme. 0 und Überworfen heißen beide „No score“.
 */
export type VoiceLang = 'de' | 'en';
const url = (k: string, l: VoiceLang) => `${import.meta.env.BASE_URL}ansage/${l === 'en' ? 'en/' : ''}${k}.mp3`;
const clips = new Map<string, Promise<AudioBuffer>>();
let ctx: AudioContext | null = null, playing: AudioBufferSourceNode | null = null, turn = 0;

function clip(c: AudioContext, src: string): Promise<AudioBuffer> {
  let p = clips.get(src);
  if (!p) {
    p = fetch(src).then(r => { if (!r.ok) throw new Error(`Ansage ${src}: ${r.status}`); return r.arrayBuffer(); }).then(b => c.decodeAudioData(b));
    clips.set(src, p);
    p.catch(() => clips.delete(src));                // beim nächsten Mal neu versuchen
  }
  return p;
}

/** Ansagen; eine laufende Ansage wird abgelöst. Ohne Ton (kein Netz, Browser sperrt) geht das Spiel normal weiter. */
export async function say(k: string, l: VoiceLang): Promise<void> {
  const mine = ++turn;
  try {
    ctx ??= new AudioContext();
    const c = ctx;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    const b = await clip(c, url(k, l));
    if (mine !== turn || c.state !== 'running') return;   // schon überholt oder Ton gesperrt: nicht verspätet nachholen
    playing?.stop();
    playing = c.createBufferSource();
    playing.buffer = b; playing.connect(c.destination); playing.start();
  } catch (e) { console.warn(e); }
}

/** Alle Ansagen nacheinander in den Zwischenspeicher holen, damit sie ohne Verzögerung (und offline) kommen */
const warmed = new Set<VoiceLang>();
export async function warmVoice(l: VoiceLang): Promise<void> {
  if (warmed.has(l)) return;
  warmed.add(l);
  try { for (let i = 180; i >= 0; i--) await fetch(url(String(i), l)); await fetch(url('bust', l)); } catch { warmed.delete(l); }
}
