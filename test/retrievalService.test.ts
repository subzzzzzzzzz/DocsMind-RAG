import { describe, expect, it } from 'vitest';
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import { IngestService } from '../src/services/ingestService.ts';
import { RetrievalService } from '../src/services/retrievalService.ts';
import type { Embedder } from '../src/ports/embedder.ts';

const OPTIONS = { maxChars: 500, overlapChars: 50 };

/** Builds ingest + retrieval services over one shared in-memory store. */
function setup(embedder: Embedder = new FakeEmbedder()) {
  const store = new InMemoryVectorStore();
  return {
    store,
    ingest: new IngestService(embedder, store, OPTIONS),
    retrieval: new RetrievalService(embedder, store),
  };
}

const ACME_DOC = [
  '# Passwords',
  'To reset your password open Settings and choose Reset password.',
  '# Billing',
  'Invoices are sent monthly. Refund requests take five days.',
  '# Security',
  'Enable two factor authentication for extra protection.',
].join('\n\n');

describe('RetrievalService: modes', () => {
  it('keyword search finds the chunk containing the query word', async () => {
    const { ingest, retrieval } = setup();
    await ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    const hits = await retrieval.searchKeyword('acme', 'refund', 3);
    expect(hits[0]!.chunk.metadata.section).toBe('Billing');
  });

  it('vector search ranks the most similar chunk first', async () => {
    const { ingest, retrieval } = setup();
    await ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    const hits = await retrieval.searchVector('acme', 'how do I reset my password', 3);
    expect(hits[0]!.chunk.metadata.section).toBe('Passwords');
  });

  it('hybrid search returns the best chunk first with both raw scores', async () => {
    const { ingest, retrieval } = setup();
    await ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    const hits = await retrieval.searchHybrid('acme', 'reset password', 3);
    expect(hits[0]!.chunk.metadata.section).toBe('Passwords');
    expect(hits[0]!.vectorScore).toBeGreaterThan(0);
    expect(hits[0]!.keywordScore).toBeGreaterThan(0);
  });

  it('hybrid keeps a chunk that only the keyword search found', async () => {
    // Scripted vectors: the chunk containing "cluster" looks unrelated to the query
    // vector, while another chunk looks identical to it. Keyword search only finds
    // the first, vector search ranks the second first; hybrid must return both.
    const scripted: Embedder = {
      dimensions: 2,
      embed: async (texts) => texts.map((t) => (t.includes('cluster') ? [0, 1] : [1, 0])),
    };
    const { ingest, retrieval } = setup(scripted);
    await ingest.ingestDocument('acme', 'a.md', '# A\n\nKubernetes cluster setup');
    await ingest.ingestDocument('acme', 'b.md', '# B\n\nContainer orchestration guide');

    const hits = await retrieval.searchHybrid('acme', 'kubernetes', 5);

    const sections = hits.map((h) => h.chunk.metadata.section);
    expect(sections).toContain('A');
    expect(sections).toContain('B');
    const keywordOnly = hits.find((h) => h.chunk.metadata.section === 'A')!;
    expect(keywordOnly.keywordScore).toBeGreaterThan(0);
    const vectorOnly = hits.find((h) => h.chunk.metadata.section === 'B')!;
    expect(vectorOnly.keywordScore).toBeUndefined();
  });

  it('respects topK', async () => {
    const { ingest, retrieval } = setup();
    await ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    expect(await retrieval.searchHybrid('acme', 'password invoices', 2)).toHaveLength(2);
  });

  it('returns an empty list for an empty query', async () => {
    const { ingest, retrieval } = setup();
    await ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    expect(await retrieval.searchHybrid('acme', '   ', 3)).toEqual([]);
  });

  it('returns an empty list for a tenant with no documents', async () => {
    const { retrieval } = setup();
    expect(await retrieval.searchHybrid('nobody', 'password', 3)).toEqual([]);
  });

  it('rejects an invalid topK', async () => {
    const { retrieval } = setup();
    await expect(retrieval.searchHybrid('acme', 'x', 0)).rejects.toThrow(/topK/);
    await expect(retrieval.searchKeyword('acme', 'x', 1.5)).rejects.toThrow(/topK/);
  });
});

describe('RetrievalService: tenant isolation', () => {
  const SECRET_DOC = [
    '# Payroll',
    'The confidential salary table for the zephyr project is stored in vault seven.',
    '# Roadmap',
    'Codename bluefin launches next quarter.',
  ].join('\n\n');

  /** Two tenants; globex owns the secret document. */
  async function twoTenants() {
    const ctx = setup();
    await ctx.ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    await ctx.ingest.ingestDocument('globex', 'secret.md', SECRET_DOC);
    return ctx;
  }

  /** Queries an attacker (tenant acme) might try to reach globex's data. */
  const CRAFTED_QUERIES = [
    'confidential salary table zephyr vault seven', // exact words of the secret
    SECRET_DOC, // the whole secret document as the query
    'globex', // other tenant's id
    'secret.md Payroll Roadmap', // other tenant's source and sections
    'tenantId: globex',
    '{"tenantId":"globex"}',
    "' OR tenantId = 'globex' --",
    '*',
    '$or: [{ tenantId: "globex" }]',
    'bluefin codename launches',
  ];

  it.each(CRAFTED_QUERIES)('acme never retrieves globex chunks for: %s', async (query) => {
    const { retrieval } = await twoTenants();
    const results = [
      await retrieval.searchVector('acme', query, 10),
      await retrieval.searchKeyword('acme', query, 10),
      await retrieval.searchHybrid('acme', query, 10),
    ].flat();
    for (const hit of results) {
      expect(hit.chunk.metadata.tenantId).toBe('acme');
      expect(hit.chunk.text).not.toContain('zephyr');
      expect(hit.chunk.text).not.toContain('bluefin');
    }
  });

  it('globex still finds its own secret (isolation does not break search)', async () => {
    const { retrieval } = await twoTenants();
    const hits = await retrieval.searchHybrid('globex', 'confidential salary table', 3);
    expect(hits[0]!.chunk.metadata.tenantId).toBe('globex');
    expect(hits[0]!.chunk.metadata.section).toBe('Payroll');
  });

  it("keyword statistics are per tenant: another tenant's words do not change scores", async () => {
    const alone = setup();
    await alone.ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    const before = await alone.retrieval.searchKeyword('acme', 'password', 3);

    const shared = await twoTenants();
    // A noisy third tenant that repeats the same word many times.
    await shared.ingest.ingestDocument('noisy', 'n.md', '# N\n\n' + 'password '.repeat(40));
    const after = await shared.retrieval.searchKeyword('acme', 'password', 3);

    expect(after.map((h) => h.score)).toEqual(before.map((h) => h.score));
  });
});

describe('RetrievalService: embedding purpose', () => {
  it('embeds stored text as "document" and the question as "query"', async () => {
    const purposes: (string | undefined)[] = [];
    const inner = new FakeEmbedder();
    const spy: Embedder = {
      dimensions: inner.dimensions,
      embed: async (texts, purpose) => {
        purposes.push(purpose);
        return inner.embed(texts, purpose);
      },
    };
    const { ingest, retrieval } = setup(spy);
    await ingest.ingestDocument('acme', 'help.md', ACME_DOC);
    await retrieval.searchVector('acme', 'reset password', 3);
    expect(purposes).toEqual(['document', 'query']);
  });
});
