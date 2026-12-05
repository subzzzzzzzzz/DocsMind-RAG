/**
 * Vector store on DataStax Astra DB (Data API collections), via `@datastax/astra-db-ts`.
 *
 * TENANT ISOLATION: every query includes `{ tenantId }` in its filter, so Astra
 * itself never returns another tenant's documents. Document ids are
 * `<tenantId>:<chunkId>`, so equal chunk ids in two tenants cannot collide.
 *
 * Astra reports cosine similarity as `(1 + cosine) / 2` in [0, 1]. We convert it
 * back to the plain cosine in [-1, 1] that the `VectorStore` contract promises, so
 * `MIN_VECTOR_SCORE` means the same thing on every store.
 */
import {
  DataAPIClient,
  vector,
  type Collection,
  type DataAPIVector,
  type VectorDoc,
} from '@datastax/astra-db-ts';
import type { Chunk, EmbeddedChunk, SearchHit, TenantId } from '../../domain/types.ts';
import type { VectorStore } from '../../ports/vectorStore.ts';

/** The Data API accepts at most 100 values in an `$in` filter. */
const IN_FILTER_LIMIT = 100;

/** How a chunk is stored in the collection. */
interface ChunkDocument extends VectorDoc {
  _id: string;
  tenantId: string;
  chunkId: string;
  source: string;
  section: string;
  contentHash: string;
  text: string;
}

/** Connection settings. */
export interface AstraOptions {
  /** Database API endpoint, e.g. `https://<id>-<region>.apps.astra.datastax.com`. */
  readonly endpoint: string;
  /** Application token (secret; never logged). */
  readonly token: string;
  /** Collection name prefix; the vector size is appended. */
  readonly collectionName: string;
  /** Embedding size; fixed for the life of the collection. */
  readonly dimensions: number;
}

/**
 * Converts a stored document back to a chunk.
 *
 * @param doc - Document read from Astra.
 */
function toChunk(doc: ChunkDocument): Chunk {
  return {
    id: doc.chunkId,
    text: doc.text,
    metadata: {
      tenantId: doc.tenantId,
      source: doc.source,
      section: doc.section,
      contentHash: doc.contentHash,
    },
  };
}

export class AstraVectorStore implements VectorStore {
  /**
   * @param collection - The Astra collection holding chunks (use `create`).
   */
  constructor(readonly collection: Collection<ChunkDocument>) {}

  /**
   * Connects and creates the collection if it does not exist yet.
   *
   * The collection name includes the vector size (e.g. `docsmind_chunks_1024`)
   * because the size cannot change after creation; switching embedding models
   * therefore never mixes incompatible vectors.
   *
   * @param options - Endpoint, token, name and dimensions.
   * @returns A ready store.
   */
  static async create(options: AstraOptions): Promise<AstraVectorStore> {
    const db = new DataAPIClient().db(options.endpoint, { token: options.token });
    const collection = await db.createCollection<ChunkDocument>(
      `${options.collectionName}_${options.dimensions}`,
      {
        vector: { dimension: options.dimensions, metric: 'cosine' },
        // The text is not filtered on; leaving it out of the index avoids the
        // size limit on indexed strings.
        indexing: { deny: ['text'] },
      },
    );
    return new AstraVectorStore(collection);
  }

  /** @inheritdoc */
  async upsert(tenantId: TenantId, items: readonly EmbeddedChunk[]): Promise<void> {
    for (const item of items) {
      // Defence in depth: refuse to store a chunk that claims a different owner.
      if (item.chunk.metadata.tenantId !== tenantId) {
        throw new Error(`Chunk ${item.chunk.id} does not belong to tenant ${tenantId}`);
      }
    }
    if (items.length === 0) return;
    // Replace semantics: remove any existing copies first, then insert.
    await this.deleteChunks(
      tenantId,
      items.map((item) => item.chunk.id),
    );
    await this.collection.insertMany(
      items.map(({ chunk, vector: values }) => ({
        _id: `${tenantId}:${chunk.id}`,
        tenantId,
        chunkId: chunk.id,
        source: chunk.metadata.source,
        section: chunk.metadata.section,
        contentHash: chunk.metadata.contentHash,
        text: chunk.text,
        $vector: vector([...values]) as DataAPIVector,
      })),
    );
  }

  /** @inheritdoc */
  async search(
    tenantId: TenantId,
    queryVector: readonly number[],
    topK: number,
  ): Promise<SearchHit[]> {
    const documents = await this.collection
      .find(
        { tenantId },
        { sort: { $vector: [...queryVector] }, limit: topK, includeSimilarity: true },
      )
      .toArray();
    return documents.map((doc) => ({
      chunk: toChunk(doc),
      // Astra: (1 + cosine) / 2  ->  plain cosine.
      score: 2 * (doc.$similarity ?? 0.5) - 1,
    }));
  }

  /** @inheritdoc */
  async listChunks(tenantId: TenantId, source?: string): Promise<Chunk[]> {
    const documents = await this.collection
      .find(source === undefined ? { tenantId } : { tenantId, source })
      .toArray();
    return documents.map(toChunk);
  }

  /** @inheritdoc */
  async deleteChunks(tenantId: TenantId, chunkIds: readonly string[]): Promise<void> {
    for (let start = 0; start < chunkIds.length; start += IN_FILTER_LIMIT) {
      const ids = chunkIds.slice(start, start + IN_FILTER_LIMIT).map((id) => `${tenantId}:${id}`);
      // `tenantId` stays in the filter even though the ids already contain it.
      await this.collection.deleteMany({ tenantId, _id: { $in: ids } });
    }
  }
}
