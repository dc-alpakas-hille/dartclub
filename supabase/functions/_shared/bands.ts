/** 60+ (60–79) und 80+ (80–99) aus den Aufnahmen je Leg; {} ohne Aufnahmen, damit „nicht erfasst“ nicht wie 0 aussieht */
export type Bands = { n60?: number; n80?: number };
export function bands(legs: { p: number; b?: 1 }[][] | undefined): Bands {
  const v = (legs ?? []).flat();
  if (!v.length) return {};
  const c = (a: number, b: number) => v.filter(x => !x.b && x.p >= a && x.p < b).length;
  return { n60: c(60, 80), n80: c(80, 100) };
}
/** Summe über mehrere Spiele; {}, sobald ein Spiel keine Aufnahmen hat */
export function sumBands(l: Bands[]): Bands {
  if (!l.length || l.some(b => b.n60 === undefined || b.n80 === undefined)) return {};
  return { n60: l.reduce((a, b) => a + b.n60!, 0), n80: l.reduce((a, b) => a + b.n80!, 0) };
}
