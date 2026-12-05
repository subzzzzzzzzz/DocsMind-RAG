/**
 * Retrieval: finds the chunks most relevant to a question.
 *
 * Three modes, so Phase 6 can compare them:
 *  - vector:  meaning-based similarity (embeddings)
 *  - keyword: exact-word relevance (BM25)
 *  - hybrid:  both, merged with reciprocal rank fusion (the one `/ask` uses)
 *
 * TENANT ISOLATION: every mode reads data only through the tenant-scoped store
 * methods (`search(tenantId, ...)` and `listChunks(tenantId)`). The query text is
 * only ever used as words/vector, never as a filter, so a crafted query cannot
 * reach another tenant's chunks.
 */
import { bm25Rank } from '../domain/bm25.ts';
import { reciprocalRankFusion } from '../domain/rrf.ts';
import type { Chunk, SearchHit, TenantId } from '../domain/types.ts';
import type { Embedder } from '../ports/embedder.ts';
import type { VectorStore } from '../ports/vectorStore.ts';

/** How many candidates each search contributes before fusion. */
const CANDIDATES_PER_SEARCH = 20;

/** A hybrid result: the fused score plus the raw score from each search that found it. */
export interface HybridHit {
  readonly chunk: Chunk;
  /** Reciprocal-rank-fusion score; only meaningful for ordering. */
  readonly score: number;
  /** Cosine similarity from vector search, if the vector search returned this chunk. */
  readonly vectorScore?: number;
  /** BM25 score from keyword search, if the keyword search returned this chunk. */
  readonly keywordScore?: number;
}

export class RetrievalService {
  /**
   * @param embedder - Embeds the question for vector search.
   * @param store - Tenant-scoped chunk storage.
   */
  constructor(
    private readonly embedder: Embedder,
    private readonly store: VectorStore,
  ) {}

  /**
   * Vector-only search.
   *
   * @param tenantId - Tenant to search in.
   * @param query - The question.
   * @param topK - Maximum hits.
   * @returns Hits by cosine similarity, best first.
   */
  async searchVector(tenantId: TenantId, query: string, topK: number): Promise<SearchHit[]> {
    assertValidTopK(topK);
    if (query.trim().length === 0) return [];
    const [queryVector] = await this.embedder.embed([query], 'query');
    if (!queryVector) throw new Error('Embedder returned no vector for the query');
    return this.store.search(tenantId, queryVector, topK);
  }

  /**
   * Keyword-only search (BM25 over this tenant's chunks).
   *
   * @param tenantId - Tenant to search in.
   * @param query - The question.
   * @param topK - Maximum hits.
   * @returns Hits by BM25 score, best first; chunks with no matching word are excluded.
   */
  async searchKeyword(tenantId: TenantId, query: string, topK: number): Promise<SearchHit[]> {
    assertValidTopK(topK);
    const chunks = await this.store.listChunks(tenantId);
    return bm25Rank(chunks, query, topK);
  }

  /**
   * Hybrid search: vector and keyword results merged by reciprocal rank fusion.
   *
   * @param tenantId - Tenant to search in.
   * @param query - The question.
   * @param topK - Maximum hits.
   * @returns Fused hits, best first, each carrying its raw per-search scores.
   */
  async searchHybrid(tenantId: TenantId, query: string, topK: number): Promise<HybridHit[]> {
    assertValidTopK(topK);
    const candidates = Math.max(topK, CANDIDATES_PER_SEARCH);
    const [vectorHits, keywordHits] = await Promise.all([
      this.searchVector(tenantId, query, candidates),
      this.searchKeyword(tenantId, query, candidates),
    ]);

    const chunksById = new Map<string, Chunk>();
    const vectorScores = new Map<string, number>();
    const keywordScores = new Map<string, number>();
    for (const hit of vectorHits) {
      chunksById.set(hit.chunk.id, hit.chunk);
      vectorScores.set(hit.chunk.id, hit.score);
    }
    for (const hit of keywordHits) {
      chunksById.set(hit.chunk.id, hit.chunk);
      keywordScores.set(hit.chunk.id, hit.score);
    }

    const fused = reciprocalRankFusion([
      vectorHits.map((hit) => hit.chunk.id),
      keywordHits.map((hit) => hit.chunk.id),
    ]);

    return fused.slice(0, topK).map(({ id, score }) => {
      const vectorScore = vectorScores.get(id);
      const keywordScore = keywordScores.get(id);
      return {
        chunk: chunksById.get(id)!,
        score,
        ...(vectorScore !== undefined ? { vectorScore } : {}),
        ...(keywordScore !== undefined ? { keywordScore } : {}),
      };
    });
  }
}

/**
 * Rejects a nonsensical result count early.
 *
 * @param topK - Requested number of results.
 * @throws Error unless it is a positive integer.
 */
function assertValidTopK(topK: number): void {
  if (!Number.isInteger(topK) || topK < 1) {
    throw new Error('topK must be a positive integer');
  }
}
