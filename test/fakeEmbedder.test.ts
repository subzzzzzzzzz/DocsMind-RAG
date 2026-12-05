import { describe, expect, it } from 'vitest';
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { cosineSimilarity } from '../src/domain/vector.ts';

describe('FakeEmbedder', () => {
  it('is deterministic: same text gives the same vector', async () => {
    const embedder = new FakeEmbedder();
    const [a] = await embedder.embed(['reset your password']);
    const [b] = await new FakeEmbedder().embed(['reset your password']);
    expect(a).toEqual(b);
  });

  it('returns one vector of the configured size per text', async () => {
    const embedder = new FakeEmbedder(64);
    const vectors = await embedder.embed(['one', 'two', 'three']);
    expect(vectors).toHaveLength(3);
    expect(vectors.every((v) => v.length === 64)).toBe(true);
  });

  it('gives higher similarity to texts that share words', async () => {
    const embedder = new FakeEmbedder();
    const [query, related, unrelated] = await embedder.embed([
      'how to reset password',
      'reset password steps',
      'quarterly revenue chart',
    ]);
    expect(cosineSimilarity(query!, related!)).toBeGreaterThan(
      cosineSimilarity(query!, unrelated!),
    );
  });

  it('returns a zero vector for text without words', async () => {
    const [vector] = await new FakeEmbedder(8).embed(['!!! ???']);
    expect(vector!.every((x) => x === 0)).toBe(true);
  });

  it('counts embedded texts so tests can prove zero embed calls', async () => {
    const embedder = new FakeEmbedder();
    await embedder.embed(['a', 'b']);
    await embedder.embed(['c']);
    expect(embedder.embeddedTextCount).toBe(3);
  });
});
