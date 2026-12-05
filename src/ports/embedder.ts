/**
 * Port: turns text into vectors.
 *
 * Implementations: `FakeEmbedder` (offline, deterministic) and, in Phase 7,
 * `VoyageEmbedder`. Services depend only on this interface.
 */
export interface Embedder {
  /** Length of every vector this embedder returns. */
  readonly dimensions: number;

  /**
   * Embeds a batch of texts.
   *
   * @param texts - Texts to embed.
   * @returns One vector per input text, in the same order.
   */
  embed(texts: readonly string[]): Promise<number[][]>;
}
