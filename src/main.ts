import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { S, saveNow } from './data/store';
import { start } from './ui/app';

// Neue Version: nie mitten im Spiel neu laden. Erst übernehmen, wenn kein Spiel läuft
// und das Gerät gerade nicht benutzt wird (gesperrt/im Hintergrund) oder die Ansicht wechselt.
let ready = false;
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() { ready = true; },
  onRegisteredSW(_url, reg) { if (reg) setInterval(() => { if (navigator.onLine) void reg.update().catch(() => {}); }, 60 * 60e3); },
});
function applyUpdate() {
  if (!ready || S.cur) return;
  ready = false; saveNow();
  void updateSW(true);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') applyUpdate(); });
addEventListener('hashchange', applyUpdate);
void start();
