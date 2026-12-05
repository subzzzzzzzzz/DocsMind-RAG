/**
 * Embedder wrapper that remembers results, used by the evaluation.
 *
 * The evaluation asks for the same question embedding several times (vector,
 * hybrid, score check, answer). With a paid embedding API that wastes calls and
 * hits rate limits, so each distinct text is embedded once.
 */
import type { EmbedPurpose, Embedder } from '../src/ports/embedder.ts';

export class CachingEmbedder implements Embedder {
  private readonly cache = new Map<string, number[]>();

  /**
   * @param inner - The real embedder.
   */
  constructor(private readonly inner: Embedder) {}

  /** @inheritdoc */
  get dimensions(): number {
    return this.inner.dimensions;
  }

  /** @inheritdoc */
  async embed(texts: readonly string[], purpose: EmbedPurpose = 'document'): Promise<number[][]> {
    const key = (text: string): string => `${purpose}\u0000${text}`;
    const missing = [...new Set(texts.filter((text) => !this.cache.has(key(text))))];
    if (missing.length > 0) {
      const vectors = await this.inner.embed(missing, purpose);
      missing.forEach((text, i) => this.cache.set(key(text), vectors[i]!));
    }
    return texts.map((text) => this.cache.get(key(text))!);
  }
}
