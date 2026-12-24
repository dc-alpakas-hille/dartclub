/** Zuordnung der zusammengefassten Ligawerte (ein Eintrag je Spieltag und Spieler) zu den einzelnen Spielen. */
interface Row { id: string; playerId: string; date: string; label?: string | null }
interface Single { matchId?: number | null; date: string; kind: 'einzel' | 'doppel'; players: string[]; label: string | null }

/**
 * Einzel, aus denen ein Ligaeintrag besteht. Die ID ist „3k:Spieltag:Spieler“; ohne passende
 * Spieltag-Nummer zählen Datum und Bezeichnung. Doppel stecken nicht im Eintrag.
 */
export function ligaGamesOf<G extends Single>(row: Row, games: G[]): G[] {
  const match = row.id.match(/^3k:(\d+):/)?.[1];
  const mine = games.filter(g => g.kind === 'einzel' && g.players.includes(row.playerId));
  const byId = match ? mine.filter(g => String(g.matchId) === match) : [];
  return byId.length ? byId : mine.filter(g => g.date === row.date && (!row.label || g.label === row.label));
}
