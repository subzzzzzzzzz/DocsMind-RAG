/**
 * Retrieval metrics.
 *
 * A "rank" is the 1-based position of the expected chunk in a result list, or
 * `null` when it was not returned at all.
 */
import type { SearchHit } from '../src/domain/types.ts';

/** The section a question's answer lives in. */
export interface ExpectedChunk {
  readonly source: string;
  readonly section: string;
}

/**
 * Finds the rank of the expected chunk in a result list.
 *
 * A section can be split into several chunks; the best-ranked one counts.
 *
 * @param hits - Results, best first.
 * @param expected - Source file and section path of the right answer.
 * @returns 1-based rank, or `null` if absent.
 */
export function findExpectedRank(
  hits: readonly Pick<SearchHit, 'chunk'>[],
  expected: ExpectedChunk,
): number | null {
  const index = hits.findIndex(
    ({ chunk }) =>
      chunk.metadata.source === expected.source && chunk.metadata.section === expected.section,
  );
  return index === -1 ? null : index + 1;
}

/** Reciprocal rank: 1 for rank 1, 0.5 for rank 2, ... and 0 when not found. */
export function reciprocalRank(rank: number | null): number {
  return rank === null ? 0 : 1 / rank;
}

/**
 * Recall@k: the share of questions whose expected chunk is in the top k.
 *
 * @param ranks - One rank per question.
 * @param k - Cut-off.
 * @returns A value in [0, 1] (0 for an empty list).
 */
export function recallAtK(ranks: readonly (number | null)[], k: number): number {
  if (ranks.length === 0) return 0;
  return ranks.filter((rank) => rank !== null && rank <= k).length / ranks.length;
}

/**
 * Mean reciprocal rank (MRR): the average of the reciprocal ranks.
 *
 * @param ranks - One rank per question.
 * @returns A value in [0, 1] (0 for an empty list).
 */
export function meanReciprocalRank(ranks: readonly (number | null)[]): number {
  if (ranks.length === 0) return 0;
  return ranks.reduce<number>((sum, rank) => sum + reciprocalRank(rank), 0) / ranks.length;
}

/**
 * Median of a list of numbers.
 *
 * @param values - Any numbers.
 * @returns The middle value (average of the two middle values for an even count); 0 for an empty list.
 */
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
