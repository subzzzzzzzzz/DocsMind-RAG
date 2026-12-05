/**
 * BM25 keyword ranking.
 *
 * BM25 scores a chunk higher when it contains the query words many times (term
 * frequency), when those words are rare across the tenant's chunks (inverse
 * document frequency), and when the chunk is short (length normalisation).
 *
 * The statistics are computed from the chunks passed in. Callers pass ONE
 * tenant's chunks only, so a tenant's word statistics never mix with another's.
 */
import { tokenize } from './text.ts';
import type { Chunk, SearchHit } from './types.ts';

/** Term-frequency saturation: how quickly repeating a word stops helping. */
const K1 = 1.2;
/** Length normalisation strength: 0 = ignore length, 1 = full normalisation. */
const B = 0.75;

/**
 * Ranks chunks against a query with BM25.
 *
 * @param chunks - Candidate chunks (one tenant's chunks).
 * @param query - The user's question.
 * @param topK - Maximum number of hits to return.
 * @returns Hits with score > 0, best first. Chunks sharing no word with the query
 *   are not returned. Ties are broken by chunk id so results are deterministic.
 */
export function bm25Rank(chunks: readonly Chunk[], query: string, topK: number): SearchHit[] {
  const queryTerms = [...new Set(tokenize(query))];
  if (queryTerms.length === 0 || chunks.length === 0) return [];

  const documents = chunks.map((chunk) => tokenize(chunk.text));
  const averageLength = documents.reduce((sum, doc) => sum + doc.length, 0) / chunks.length || 1;

  // Number of chunks containing each query term.
  const documentFrequency = new Map<string, number>();
  for (const term of queryTerms) {
    documentFrequency.set(term, documents.filter((doc) => doc.includes(term)).length);
  }

  const hits: SearchHit[] = [];
  documents.forEach((doc, index) => {
    let score = 0;
    for (const term of queryTerms) {
      const termFrequency = doc.filter((token) => token === term).length;
      if (termFrequency === 0) continue;
      const matching = documentFrequency.get(term) ?? 0;
      // "+ 1" inside the log keeps the value positive even for very common words.
      const idf = Math.log(1 + (chunks.length - matching + 0.5) / (matching + 0.5));
      const lengthFactor = 1 - B + (B * doc.length) / averageLength;
      score += (idf * termFrequency * (K1 + 1)) / (termFrequency + K1 * lengthFactor);
    }
    if (score > 0) hits.push({ chunk: chunks[index]!, score });
  });

  return hits
    .sort((a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id))
    .slice(0, topK);
}
