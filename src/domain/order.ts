/**
 * Wurfreihenfolge bei Trainingsspielen ("Anwurf").
 * Die Reihenfolge der pids ist die Wurfreihenfolge; pids[0] wirft das Spiel an.
 */

/** Reihenfolge so drehen, dass `starter` anfängt; die übrigen folgen in derselben Runde wie vorher */
export function startWith(pids: string[], starter: string): string[] {
  const i = pids.indexOf(starter);
  return i <= 0 ? [...pids] : [...pids.slice(i), ...pids.slice(0, i)];
}

/** Standard fürs nächste Spiel: der Nächste in der Runde fängt an (A,B,C → B,C,A) */
export function nextOrder(pids: string[]): string[] {
  return pids.length > 1 ? [...pids.slice(1), pids[0]] : [...pids];
}

/** Auslosen: ganze Reihenfolge zufällig (Fisher-Yates), bei zwei Spielern also nur, wer anfängt */
export function drawOrder(pids: string[], rnd: () => number = Math.random): string[] {
  const a = [...pids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
