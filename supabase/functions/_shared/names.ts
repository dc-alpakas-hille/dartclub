/** Leerzeichen vereinheitlichen */
export const nm = (s: string) => s.trim().replace(/\s+/g, ' ');
/** Name ohne angehängte Ziffer: 3K führt Aushilfen teils als „Max Muster 1“ oder „Max Muster1“ */
export const plain = (s: string) => nm(s).replace(/\s*\d+$/, '');
/** Spieler-ID zu einem 3K-Namen: zuerst der genaue Name, dann ohne angehängte Ziffer */
export const findPlayer = (byName: Map<string, string>, n: string) => byName.get(nm(n).toLowerCase()) ?? byName.get(plain(n).toLowerCase());
/** Gleicher Spieler oder gleiche Paarung (Reihenfolge „A & B“ / „B & A“, Groß-/Kleinschreibung und angehängte Ziffern egal) */
export const sameName = (a: unknown, b: unknown) => {
  const k = (x: unknown) => String(x ?? '').toLowerCase().split(' & ').map(plain).sort().join(' & ');
  return k(a) === k(b);
};
