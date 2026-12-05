/**
 * Port: turns text into vectors.
 *
 * Implementations: `FakeEmbedder` (offline, deterministic) and `VoyageEmbedder`.
 * Services depend only on this interface.
 */

/**
 * Why the text is being embedded. Retrieval models embed a stored document and a
 * search question slightly differently, so the caller says which one it is.
 */
export type EmbedPurpose = 'document' | 'query';

export interface Embedder {
  /** Length of every vector this embedder returns. */
  readonly dimensions: number;

  /**
   * Embeds a batch of texts.
   *
   * @param texts - Texts to embed.
   * @param purpose - `document` for text that will be stored (default), `query` for a question.
   * @returns One vector per input text, in the same order.
   */
  embed(texts: readonly string[], purpose?: EmbedPurpose): Promise<number[][]>;
}
