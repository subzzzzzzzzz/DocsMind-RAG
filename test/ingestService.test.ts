import { describe, expect, it } from 'vitest';
import { createTestContext } from './helpers.ts';

const DOC =
  '# Alpha\n\nAlpha body text.\n\n# Beta\n\nBeta body text.\n\n# Gamma\n\nGamma body text.';

describe('IngestService', () => {
  it('stores chunks with tenant, source, section and hash metadata', async () => {
    const { ingestService, store } = createTestContext();
    const result = await ingestService.ingestDocument('t1', 'guide.md', DOC);
    expect(result).toEqual({
      source: 'guide.md',
      chunksTotal: 3,
      chunksAdded: 3,
      chunksUnchanged: 0,
      chunksRemoved: 0,
    });
    const stored = await store.listChunks('t1', 'guide.md');
    expect(stored.map((c) => c.metadata.section).sort()).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(stored.every((c) => c.metadata.tenantId === 't1')).toBe(true);
  });

  it('makes ZERO embedding calls when an unchanged document is re-ingested', async () => {
    const { ingestService, embedder } = createTestContext();
    await ingestService.ingestDocument('t1', 'guide.md', DOC);
    const callsAfterFirst = embedder.embeddedTextCount;

    const result = await ingestService.ingestDocument('t1', 'guide.md', DOC);

    expect(embedder.embeddedTextCount).toBe(callsAfterFirst);
    expect(result).toMatchObject({ chunksAdded: 0, chunksUnchanged: 3, chunksRemoved: 0 });
  });

  it('embeds only the changed chunk when one section is edited', async () => {
    const { ingestService, embedder, store } = createTestContext();
    await ingestService.ingestDocument('t1', 'guide.md', DOC);
    const before = embedder.embeddedTextCount;

    const edited = DOC.replace('Beta body text.', 'Beta was rewritten.');
    const result = await ingestService.ingestDocument('t1', 'guide.md', edited);

    expect(embedder.embeddedTextCount - before).toBe(1);
    expect(result).toMatchObject({ chunksAdded: 1, chunksUnchanged: 2, chunksRemoved: 1 });
    const texts = (await store.listChunks('t1', 'guide.md')).map((c) => c.text).join('|');
    expect(texts).toContain('Beta was rewritten.');
    expect(texts).not.toContain('Beta body text.');
  });

  it('deletes chunks of a section that was removed from the document', async () => {
    const { ingestService, store } = createTestContext();
    await ingestService.ingestDocument('t1', 'guide.md', DOC);
    const result = await ingestService.ingestDocument(
      't1',
      'guide.md',
      '# Alpha\n\nAlpha body text.',
    );
    expect(result).toMatchObject({ chunksTotal: 1, chunksAdded: 0, chunksRemoved: 2 });
    expect(await store.listChunks('t1', 'guide.md')).toHaveLength(1);
  });

  it('keeps tenants independent even when they use the same source name', async () => {
    const { ingestService, embedder, store } = createTestContext();
    await ingestService.ingestDocument('t1', 'guide.md', DOC);
    const before = embedder.embeddedTextCount;

    // Tenant t2 uploads the same file: it must be indexed on its own, not skipped.
    const result = await ingestService.ingestDocument('t2', 'guide.md', DOC);

    expect(result.chunksAdded).toBe(3);
    expect(embedder.embeddedTextCount - before).toBe(3);
    expect(await store.listChunks('t1')).toHaveLength(3);
    expect(await store.listChunks('t2')).toHaveLength(3);
  });

  it('does not touch other documents of the same tenant', async () => {
    const { ingestService, store } = createTestContext();
    await ingestService.ingestDocument('t1', 'a.md', '# A\n\nfirst doc');
    await ingestService.ingestDocument('t1', 'b.md', '# B\n\nsecond doc');
    await ingestService.ingestDocument('t1', 'a.md', '# A\n\nfirst doc edited');
    expect(await store.listChunks('t1', 'b.md')).toHaveLength(1);
  });

  it('fails if the embedder returns the wrong number of vectors', async () => {
    const { ingestService, embedder } = createTestContext();
    embedder.embed = async () => [[1]];
    await expect(ingestService.ingestDocument('t1', 'guide.md', DOC)).rejects.toThrow(
      /Embedder returned 1 vectors for 3 chunks/,
    );
  });
});
