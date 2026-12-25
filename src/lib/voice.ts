/**
 * Ansage der Aufnahme mit fertigen Aufnahmen (public/ansage: 0–180 und „Überworfen“).
 * Bewusst nicht über die Sprachausgabe des Browsers: unter Linux fehlen dort oft deutsche Stimmen.
 * Erzeugt mit Piper, Stimme de_DE-thorsten-medium (CC0). Die 10 heißt „zehn Punkte“, einzeln war sie schlecht zu verstehen.
 */
const url = (k: string) => `${import.meta.env.BASE_URL}ansage/${k}.mp3`;
const clips = new Map<string, Promise<AudioBuffer>>();
let ctx: AudioContext | null = null, playing: AudioBufferSourceNode | null = null, turn = 0;

function clip(c: AudioContext, k: string): Promise<AudioBuffer> {
  let p = clips.get(k);
  if (!p) {
    p = fetch(url(k)).then(r => { if (!r.ok) throw new Error(`Ansage ${k}: ${r.status}`); return r.arrayBuffer(); }).then(b => c.decodeAudioData(b));
    clips.set(k, p);
    p.catch(() => clips.delete(k));                // beim nächsten Mal neu versuchen
  }
  return p;
}

/** Ansagen; eine laufende Ansage wird abgelöst. Ohne Ton (kein Netz, Browser sperrt) geht das Spiel normal weiter. */
export async function say(k: string): Promise<void> {
  const mine = ++turn;
  try {
    ctx ??= new AudioContext();
    const c = ctx;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    const b = await clip(c, k);
    if (mine !== turn || c.state !== 'running') return;   // schon überholt oder Ton gesperrt: nicht verspätet nachholen
    playing?.stop();
    playing = c.createBufferSource();
    playing.buffer = b; playing.connect(c.destination); playing.start();
  } catch (e) { console.warn(e); }
}

/** Alle Ansagen nacheinander in den Zwischenspeicher holen, damit sie ohne Verzögerung (und offline) kommen */
let warmed = false;
export async function warmVoice(): Promise<void> {
  if (warmed) return;
  warmed = true;
  try { for (let i = 180; i >= 0; i--) await fetch(url(String(i))); await fetch(url('bust')); } catch { warmed = false; }
}
