/**
 * In-memory vector store: the default store and the reference implementation
 * of the `VectorStore` contract.
 *
 * Data is kept in one Map per tenant. Every operation first picks the caller's
 * tenant map, so other tenants' chunks are never even visited (isolation by
 * construction, not by a filter that could be forgotten).
 */
import { cosineSimilarity } from '../../domain/vector.js';
import type { Chunk, EmbeddedChunk, SearchHit, TenantId } from '../../domain/types.js';
import type { VectorStore } from '../../ports/vectorStore.js';

export class InMemoryVectorStore implements VectorStore {
  /** tenantId -> (chunkId -> stored chunk with vector). */
  private readonly tenants = new Map<TenantId, Map<string, EmbeddedChunk>>();

  /** @inheritdoc */
  async upsert(tenantId: TenantId, items: readonly EmbeddedChunk[]): Promise<void> {
    for (const item of items) {
      // Defence in depth: refuse to store a chunk that claims a different owner.
      if (item.chunk.metadata.tenantId !== tenantId) {
        throw new Error(`Chunk ${item.chunk.id} does not belong to tenant ${tenantId}`);
      }
    }
    const store = this.tenantMap(tenantId, true);
    for (const item of items) {
      store.set(item.chunk.id, item);
    }
  }

  /** @inheritdoc */
  async search(
    tenantId: TenantId,
    queryVector: readonly number[],
    topK: number,
  ): Promise<SearchHit[]> {
    const hits: SearchHit[] = [];
    for (const { chunk, vector } of this.tenantMap(tenantId, false).values()) {
      hits.push({ chunk, score: cosineSimilarity(queryVector, vector) });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  /** @inheritdoc */
  async listChunks(tenantId: TenantId, source?: string): Promise<Chunk[]> {
    const chunks = [...this.tenantMap(tenantId, false).values()].map((item) => item.chunk);
    return source === undefined ? chunks : chunks.filter((c) => c.metadata.source === source);
  }

  /** @inheritdoc */
  async deleteChunks(tenantId: TenantId, chunkIds: readonly string[]): Promise<void> {
    const store = this.tenantMap(tenantId, false);
    for (const id of chunkIds) {
      store.delete(id);
    }
  }

  /**
   * Returns the map for one tenant.
   *
   * @param tenantId - Tenant to look up.
   * @param create - Create the map if missing (writes) or return an empty one (reads).
   */
  private tenantMap(tenantId: TenantId, create: boolean): Map<string, EmbeddedChunk> {
    let store = this.tenants.get(tenantId);
    if (!store) {
      store = new Map();
      if (create) this.tenants.set(tenantId, store);
    }
    return store;
  }
}
