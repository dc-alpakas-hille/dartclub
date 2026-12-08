/** Checkout-Wege für Double Out: kürzester Weg, dann gängige Doppel bevorzugt. */

interface D { l: string; v: number; c: number }

const SETUP: D[] = (() => {
  const a: D[] = [];
  for (let n = 20; n >= 1; n--) a.push({ l: 'T' + n, v: 3 * n, c: 1 + (20 - n) * 0.05 });
  for (let n = 20; n >= 1; n--) a.push({ l: String(n), v: n, c: 1.3 + (20 - n) * 0.01 });
  a.push({ l: '25', v: 25, c: 1.6 }, { l: 'Bull', v: 50, c: 2 });
  for (let n = 20; n >= 1; n--) a.push({ l: 'D' + n, v: 2 * n, c: 2.4 });
  return a;
})();

const FINISH: D[] = [
  ...[20, 16, 8, 18, 12, 10, 14, 4, 6, 2, 19, 17, 15, 13, 11, 9, 7, 5, 3, 1].map((n, i) => ({ l: 'D' + n, v: 2 * n, c: i * 0.08 })),
  { l: 'Bull', v: 50, c: 1.2 },
];

const cache = new Map<number, string[] | null>();

export function checkoutRoute(rest: number): string[] | null {
  if (cache.has(rest)) return cache.get(rest)!;
  let best: string[] | null = null;
  let bc = Infinity;
  if (rest >= 2 && rest <= 170) {
    for (const f of FINISH) if (f.v === rest && f.c < bc) { best = [f.l]; bc = f.c; }
    if (!best) for (const a of SETUP) for (const f of FINISH)
      if (a.v + f.v === rest && a.c + f.c < bc) { bc = a.c + f.c; best = [a.l, f.l]; }
    if (!best) for (const a of SETUP) {
      if (a.v >= rest) continue;
      for (const b of SETUP) {
        if (a.v + b.v >= rest) continue;
        for (const f of FINISH)
          if (a.v + b.v + f.v === rest && a.c + b.c + f.c < bc) { bc = a.c + b.c + f.c; best = [a.l, b.l, f.l]; }
      }
    }
  }
  cache.set(rest, best);
  return best;
}

/** Rest lässt sich mit einem Dart aufs Doppel beenden */
export const onDouble = (rest: number) => rest === 50 || (rest >= 2 && rest <= 40 && rest % 2 === 0);
