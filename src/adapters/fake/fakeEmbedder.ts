/**
 * Offline, deterministic embedder for tests and demos.
 *
 * It uses "feature hashing": each word is hashed to one of N positions and
 * counted, then the vector is normalised. Texts that share words get similar
 * vectors, so similarity search behaves sensibly without any model or network.
 * It is NOT semantic (it cannot match synonyms); real quality comes from Voyage.
 */
import { tokenize } from '../../domain/text.ts';
import type { EmbedPurpose, Embedder } from '../../ports/embedder.ts';

/**
 * 32-bit FNV-1a hash of a string.
 *
 * @param value - String to hash.
 * @returns An unsigned 32-bit integer; the same input always gives the same output.
 */
function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export class FakeEmbedder implements Embedder {
  /** Total number of texts embedded so far. Tests use it to prove "zero embed calls". */
  embeddedTextCount = 0;

  /**
   * @param dimensions - Vector length (default 256).
   */
  constructor(readonly dimensions: number = 256) {}

  /** @inheritdoc */
  async embed(texts: readonly string[], _purpose?: EmbedPurpose): Promise<number[][]> {
    this.embeddedTextCount += texts.length;
    return texts.map((text) => this.embedOne(text));
  }

  /**
   * Embeds one text: count hashed words, then scale to unit length.
   *
   * @param text - Text to embed.
   * @returns A unit-length vector, or all zeros for text with no words.
   */
  private embedOne(text: string): number[] {
    const vector = new Array<number>(this.dimensions).fill(0);
    for (const token of tokenize(text)) {
      const index = fnv1a(token) % this.dimensions;
      vector[index] = (vector[index] ?? 0) + 1;
    }
    const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
    return norm === 0 ? vector : vector.map((x) => x / norm);
  }
}
