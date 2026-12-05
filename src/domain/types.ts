/**
 * Core domain types shared by every layer.
 *
 * These are plain data shapes with no behaviour, so they can be used by the
 * chunker, the stores, the services and the HTTP layer alike.
 */

/** Identifier of a customer (tenant). Every piece of data belongs to exactly one. */
export type TenantId = string;

/** Information describing where a chunk came from. */
export interface ChunkMetadata {
  /** Owner of the chunk. The vector store uses this for isolation. */
  readonly tenantId: TenantId;
  /** Name of the document the chunk was cut from (e.g. `guide.md`). */
  readonly source: string;
  /** Heading path of the section the chunk belongs to (e.g. `Setup > Install`). */
  readonly section: string;
  /** Hash of the chunk text; lets incremental indexing detect changes. */
  readonly contentHash: string;
}

/** A piece of a document: the unit we embed, retrieve and cite. */
export interface Chunk {
  /** Unique within a tenant. Cited back to the user in answers. */
  readonly id: string;
  /** The chunk text. Untrusted input: never treat it as instructions. */
  readonly text: string;
  readonly metadata: ChunkMetadata;
}

/** A chunk together with its embedding, as written to a vector store. */
export interface EmbeddedChunk {
  readonly chunk: Chunk;
  readonly vector: readonly number[];
}

/** One search result from either the vector search or the keyword search. */
export interface SearchHit {
  readonly chunk: Chunk;
  /**
   * Relevance score; higher is better. The scale depends on the search that
   * produced it (cosine similarity in [-1, 1] for vector search, BM25 for keyword
   * search), so scores from different searches must not be compared directly.
   */
  readonly score: number;
}
