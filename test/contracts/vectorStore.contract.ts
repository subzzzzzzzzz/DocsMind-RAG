/**
 * Reusable contract tests for any `VectorStore` implementation.
 *
 * Phase 1 runs them against `InMemoryVectorStore`; Phase 7 runs the very same
 * tests against `AstraVectorStore`, proving both behave identically.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Chunk, EmbeddedChunk } from '../../src/domain/types.ts';
import type { VectorStore } from '../../src/ports/vectorStore.ts';

/** Builds a chunk owned by `tenantId` for tests. */
function makeChunk(tenantId: string, id: string, source = 'doc.md'): Chunk {
  return {
    id,
    text: `text of ${id}`,
    metadata: { tenantId, source, section: 'Intro', contentHash: `hash-${id}` },
  };
}

/** Builds a stored item (chunk + vector). */
function item(tenantId: string, id: string, vector: number[], source?: string): EmbeddedChunk {
  return { chunk: makeChunk(tenantId, id, source), vector };
}

/**
 * Registers the contract tests.
 *
 * @param name - Display name of the implementation under test.
 * @param createStore - Returns a fresh, empty store for each test (may be async).
 */
export function runVectorStoreContract(
  name: string,
  createStore: () => VectorStore | Promise<VectorStore>,
): void {
  describe(`VectorStore contract: ${name}`, () => {
    let store: VectorStore;

    beforeEach(async () => {
      store = await createStore();
    });

    it('returns hits sorted by similarity and respects topK', async () => {
      await store.upsert('t1', [
        item('t1', 'far', [0, 1]),
        item('t1', 'near', [1, 0]),
        item('t1', 'mid', [1, 1]),
      ]);
      const hits = await store.search('t1', [1, 0], 2);
      expect(hits.map((h) => h.chunk.id)).toEqual(['near', 'mid']);
      expect(hits[0]!.score).toBeGreaterThan(hits[1]!.score);
    });

    it('replaces a chunk when the same id is upserted again', async () => {
      await store.upsert('t1', [item('t1', 'a', [1, 0])]);
      await store.upsert('t1', [item('t1', 'a', [0, 1])]);
      expect(await store.listChunks('t1')).toHaveLength(1);
      const hits = await store.search('t1', [0, 1], 1);
      expect(hits[0]!.score).toBeCloseTo(1);
    });

    it("never returns another tenant's chunks from search", async () => {
      await store.upsert('t1', [item('t1', 'mine', [1, 0])]);
      await store.upsert('t2', [item('t2', 'theirs', [1, 0])]);
      const hits = await store.search('t1', [1, 0], 10);
      expect(hits.map((h) => h.chunk.id)).toEqual(['mine']);
    });

    it("never lists another tenant's chunks", async () => {
      await store.upsert('t1', [item('t1', 'mine', [1, 0])]);
      await store.upsert('t2', [item('t2', 'theirs', [1, 0])]);
      expect((await store.listChunks('t1')).map((c) => c.id)).toEqual(['mine']);
    });

    it('allows two tenants to use the same chunk id without collision', async () => {
      await store.upsert('t1', [item('t1', 'same', [1, 0])]);
      await store.upsert('t2', [item('t2', 'same', [0, 1])]);
      expect(await store.listChunks('t1')).toHaveLength(1);
      expect(await store.listChunks('t2')).toHaveLength(1);
    });

    it('rejects a chunk whose metadata names a different tenant', async () => {
      await expect(store.upsert('t1', [item('t2', 'x', [1, 0])])).rejects.toThrow();
    });

    it("does not let tenant B delete tenant A's chunk", async () => {
      await store.upsert('t1', [item('t1', 'keep', [1, 0])]);
      await store.deleteChunks('t2', ['keep']);
      expect(await store.listChunks('t1')).toHaveLength(1);
    });

    it('deletes chunks by id and ignores unknown ids', async () => {
      await store.upsert('t1', [item('t1', 'a', [1, 0]), item('t1', 'b', [0, 1])]);
      await store.deleteChunks('t1', ['a', 'does-not-exist']);
      expect((await store.listChunks('t1')).map((c) => c.id)).toEqual(['b']);
    });

    it('filters listChunks by source', async () => {
      await store.upsert('t1', [
        item('t1', 'a', [1, 0], 'one.md'),
        item('t1', 'b', [0, 1], 'two.md'),
      ]);
      const chunks = await store.listChunks('t1', 'two.md');
      expect(chunks.map((c) => c.id)).toEqual(['b']);
    });

    it('reports plain cosine similarity: 1 identical, 0 orthogonal, -1 opposite', async () => {
      await store.upsert('t1', [
        item('t1', 'same', [1, 0]),
        item('t1', 'orthogonal', [0, 1]),
        item('t1', 'opposite', [-1, 0]),
      ]);
      const hits = await store.search('t1', [1, 0], 3);
      const score = (id: string) => hits.find((h) => h.chunk.id === id)!.score;
      expect(score('same')).toBeCloseTo(1, 3);
      expect(score('orthogonal')).toBeCloseTo(0, 3);
      expect(score('opposite')).toBeCloseTo(-1, 3);
    });

    it('returns empty results for a tenant with no data', async () => {
      expect(await store.search('nobody', [1, 0], 5)).toEqual([]);
      expect(await store.listChunks('nobody')).toEqual([]);
    });
  });
}
