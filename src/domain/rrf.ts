/**
 * Reciprocal Rank Fusion (RRF): merges several ranked lists into one.
 *
 * Each list gives an item `1 / (k + rank)` points (rank starts at 1); an item's
 * final score is the sum over all lists. Only ranks are used, never the raw
 * scores, which is why it can merge searches with incomparable scales (cosine
 * similarity vs BM25). Items that appear high in several lists win.
 */

/** Standard RRF constant; larger values flatten the difference between ranks. */
export const DEFAULT_RRF_K = 60;

/** An item id with its fused score. */
export interface FusedItem {
  readonly id: string;
  readonly score: number;
}

/**
 * Fuses ranked lists of ids.
 *
 * @param rankings - Each inner list is ordered best first.
 * @param k - RRF constant (default 60).
 * @returns Ids sorted by fused score, best first. Ties keep the order of first appearance.
 */
export function reciprocalRankFusion(
  rankings: readonly (readonly string[])[],
  k: number = DEFAULT_RRF_K,
): FusedItem[] {
  // A Map keeps insertion order, which gives the "first appearance" tie-break.
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, index) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + index + 1));
    });
  }
  return [...scores.entries()]
    .map(([id, score]) => ({ id, score }))
    .sort((a, b) => b.score - a.score);
}
