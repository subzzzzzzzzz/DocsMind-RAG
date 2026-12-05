/**
 * Ingestion with incremental indexing.
 *
 * Re-uploading a document only embeds chunks that are new. Chunk ids come from
 * the chunk content (see `chunker.ts`), so comparing ids tells us exactly which
 * chunks are unchanged, new, or stale. Unchanged documents cost zero embedding calls.
 */
import { chunkDocument, type ChunkOptions } from '../domain/chunker.ts';
import type { EmbeddedChunk, TenantId } from '../domain/types.ts';
import type { Embedder } from '../ports/embedder.ts';
import type { VectorStore } from '../ports/vectorStore.ts';

/** Summary of one ingest call. */
export interface IngestResult {
  readonly source: string;
  /** Chunks the document has after this ingest. */
  readonly chunksTotal: number;
  /** Chunks that were new and therefore embedded. */
  readonly chunksAdded: number;
  /** Chunks that already existed unchanged (no embedding call). */
  readonly chunksUnchanged: number;
  /** Chunks of the previous version that no longer exist and were deleted. */
  readonly chunksRemoved: number;
}

export class IngestService {
  /**
   * @param embedder - Turns chunk text into vectors.
   * @param store - Where chunks are saved.
   * @param chunkOptions - Chunk size settings.
   */
  constructor(
    private readonly embedder: Embedder,
    private readonly store: VectorStore,
    private readonly chunkOptions: ChunkOptions,
  ) {}

  /**
   * Adds or updates one document for a tenant.
   *
   * New chunks are written BEFORE stale ones are deleted. If the process crashes
   * in between, the document briefly has extra old chunks, but never loses data;
   * running the ingest again repairs it.
   *
   * @param tenantId - Tenant that owns the document.
   * @param source - Document name, unique per tenant.
   * @param content - Full document text.
   * @returns Counts of added, unchanged and removed chunks.
   */
  async ingestDocument(tenantId: TenantId, source: string, content: string): Promise<IngestResult> {
    const chunks = chunkDocument(tenantId, source, content, this.chunkOptions);
    const existing = await this.store.listChunks(tenantId, source);

    const existingIds = new Set(existing.map((chunk) => chunk.id));
    const newIds = new Set(chunks.map((chunk) => chunk.id));

    const chunksToAdd = chunks.filter((chunk) => !existingIds.has(chunk.id));
    const staleIds = existing.filter((chunk) => !newIds.has(chunk.id)).map((chunk) => chunk.id);

    if (chunksToAdd.length > 0) {
      const vectors = await this.embedder.embed(
        chunksToAdd.map((chunk) => chunk.text),
        'document',
      );
      if (vectors.length !== chunksToAdd.length) {
        throw new Error(
          `Embedder returned ${vectors.length} vectors for ${chunksToAdd.length} chunks`,
        );
      }
      const items: EmbeddedChunk[] = chunksToAdd.map((chunk, i) => ({
        chunk,
        vector: vectors[i]!,
      }));
      await this.store.upsert(tenantId, items);
    }
    if (staleIds.length > 0) {
      await this.store.deleteChunks(tenantId, staleIds);
    }

    return {
      source,
      chunksTotal: chunks.length,
      chunksAdded: chunksToAdd.length,
      chunksUnchanged: chunks.length - chunksToAdd.length,
      chunksRemoved: staleIds.length,
    };
  }
}
