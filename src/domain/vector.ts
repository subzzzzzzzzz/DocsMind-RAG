/**
 * Vector math used for similarity search.
 */

/**
 * Cosine similarity between two vectors of the same length.
 *
 * @param a - First vector.
 * @param b - Second vector.
 * @returns A value in [-1, 1]; 0 when either vector is all zeros.
 * @throws Error if the lengths differ (a sign of mixing embedding models).
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dimension mismatch: ${a.length} vs ${b.length}`);
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
