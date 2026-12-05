import { describe, expect, it } from 'vitest';
import { CachingEmbedder } from '../eval/cachingEmbedder.ts';
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';

describe('CachingEmbedder', () => {
  it('embeds each distinct text once', async () => {
    const inner = new FakeEmbedder();
    const cached = new CachingEmbedder(inner);
    await cached.embed(['a', 'b', 'a'], 'query');
    await cached.embed(['a', 'b'], 'query');
    expect(inner.embeddedTextCount).toBe(2);
  });

  it('returns vectors in input order, including repeats', async () => {
    const cached = new CachingEmbedder(new FakeEmbedder());
    const [x, y, x2] = await cached.embed(['alpha', 'beta', 'alpha']);
    expect(x).toEqual(x2);
    expect(x).not.toEqual(y);
  });

  it('keeps document and query embeddings separate', async () => {
    const inner = new FakeEmbedder();
    const cached = new CachingEmbedder(inner);
    await cached.embed(['same'], 'document');
    await cached.embed(['same'], 'query');
    expect(inner.embeddedTextCount).toBe(2);
  });

  it('exposes the inner dimensions', () => {
    expect(new CachingEmbedder(new FakeEmbedder(64)).dimensions).toBe(64);
  });
});
