/**
 * Port: stores chunks with their vectors and searches them.
 *
 * TENANT ISOLATION RULE: `tenantId` is the first argument of every method and
 * is applied inside the store's own query. A caller cannot read or change
 * another tenant's data because no method exists that works without a tenant.
 */
import type { Chunk, EmbeddedChunk, SearchHit, TenantId } from '../domain/types.js';

export interface VectorStore {
  /**
   * Inserts or replaces chunks (matched by chunk id within the tenant).
   *
   * @param tenantId - Tenant the chunks are written for.
   * @param items - Chunks with their vectors.
   * @throws Error if any chunk's `metadata.tenantId` differs from `tenantId`.
   */
  upsert(tenantId: TenantId, items: readonly EmbeddedChunk[]): Promise<void>;

  /**
   * Finds the chunks most similar to a query vector, within one tenant only.
   *
   * @param tenantId - Tenant to search in.
   * @param queryVector - Embedding of the question.
   * @param topK - Maximum number of hits to return.
   * @returns Hits sorted by descending score.
   */
  search(tenantId: TenantId, queryVector: readonly number[], topK: number): Promise<SearchHit[]>;

  /**
   * Lists a tenant's chunks (used for keyword indexing and incremental updates).
   *
   * @param tenantId - Tenant to list.
   * @param source - Optional: only chunks from this document.
   */
  listChunks(tenantId: TenantId, source?: string): Promise<Chunk[]>;

  /**
   * Deletes chunks by id within a tenant. Unknown ids are ignored.
   *
   * @param tenantId - Tenant that owns the chunks.
   * @param chunkIds - Ids to delete.
   */
  deleteChunks(tenantId: TenantId, chunkIds: readonly string[]): Promise<void>;
}
