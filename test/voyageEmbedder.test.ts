import { describe, expect, it, vi } from 'vitest';
import { VoyageEmbedder } from '../src/adapters/voyage/voyageEmbedder.ts';

const KEY = 'pa-TEST-SECRET-KEY';

/** A vector of the right size whose first value identifies it. */
const vec = (marker: number): number[] => [marker, ...Array<number>(1023).fill(0)];

/** A successful Voyage response for the given markers (returned in the given order). */
function okResponse(items: { index: number; marker: number }[]): Response {
  return new Response(
    JSON.stringify({
      object: 'list',
      data: items.map((i) => ({ object: 'embedding', index: i.index, embedding: vec(i.marker) })),
      model: 'voyage-4',
      usage: { total_tokens: 5 },
    }),
    { status: 200 },
  );
}

/** An error response in Voyage's `{ detail }` shape. */
const errorResponse = (status: number, detail = 'boom'): Response =>
  new Response(JSON.stringify({ detail }), { status });

/** Embedder wired to a mock fetch and an instant sleep. */
function makeEmbedder(fetchFn: typeof fetch, maxAttempts = 4) {
  const sleep = vi.fn(async (_ms: number) => {});
  const embedder = new VoyageEmbedder({
    apiKey: KEY,
    model: 'voyage-4',
    fetchFn,
    sleep,
    maxAttempts,
    baseDelayMs: 10,
  });
  return { embedder, sleep };
}

describe('VoyageEmbedder: request', () => {
  it('posts the documented request to the embeddings endpoint', async () => {
    const fetchFn = vi.fn(async () => okResponse([{ index: 0, marker: 1 }]));
    const { embedder } = makeEmbedder(fetchFn as unknown as typeof fetch);

    await embedder.embed(['hello'], 'query');

    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.voyageai.com/v1/embeddings');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(headers['content-type']).toBe('application/json');
    expect(JSON.parse(init.body as string)).toEqual({
      input: ['hello'],
      model: 'voyage-4',
      input_type: 'query',
    });
  });

  it('uses input_type "document" by default', async () => {
    const fetchFn = vi.fn(async () => okResponse([{ index: 0, marker: 1 }]));
    await makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(['a']);
    const body = JSON.parse(
      (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
    );
    expect(body.input_type).toBe('document');
  });

  it('splits more than 128 texts into several requests and keeps the order', async () => {
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      const input = JSON.parse(init.body as string).input as string[];
      return okResponse(input.map((text, index) => ({ index, marker: Number(text) })));
    });
    const texts = Array.from({ length: 300 }, (_, i) => String(i));
    const vectors = await makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(texts);
    expect(fetchFn).toHaveBeenCalledTimes(3); // 128 + 128 + 44
    expect(vectors.map((v) => v[0])).toEqual(texts.map(Number));
  });

  it('makes no request for an empty list', async () => {
    const fetchFn = vi.fn();
    expect(await makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed([])).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe('VoyageEmbedder: response handling', () => {
  it('puts vectors back in input order using the index field', async () => {
    const fetchFn = vi.fn(async () =>
      okResponse([
        { index: 1, marker: 20 },
        { index: 0, marker: 10 },
      ]),
    );
    const vectors = await makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed([
      'a',
      'b',
    ]);
    expect(vectors.map((v) => v[0])).toEqual([10, 20]);
  });

  it('rejects a wrong number of embeddings', async () => {
    const fetchFn = vi.fn(async () => okResponse([{ index: 0, marker: 1 }]));
    await expect(
      makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(['a', 'b']),
    ).rejects.toThrow(/1 embeddings for 2 texts/);
  });

  it('rejects vectors of an unexpected size', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2, 3] }] }), {
          status: 200,
        }),
    );
    await expect(
      makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(['a']),
    ).rejects.toThrow(/3-dimension vector, expected 1024/);
  });

  it('rejects an unexpected response shape', async () => {
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ nope: true }), { status: 200 }),
    );
    await expect(
      makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(['a']),
    ).rejects.toThrow(/unexpected response shape/);
  });
});

describe('VoyageEmbedder: errors and retries', () => {
  it('retries a 429 with growing delays and then succeeds', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(429, 'rate limited'))
      .mockResolvedValueOnce(errorResponse(503))
      .mockResolvedValueOnce(okResponse([{ index: 0, marker: 7 }]));
    const { embedder, sleep } = makeEmbedder(fetchFn as unknown as typeof fetch);

    const vectors = await embedder.embed(['a']);

    expect(vectors[0]![0]).toBe(7);
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([10, 20]); // 10ms, then doubled
  });

  it('gives up after maxAttempts and reports the status and message', async () => {
    const fetchFn = vi.fn(async () => errorResponse(429, 'rate limited'));
    const { embedder } = makeEmbedder(fetchFn as unknown as typeof fetch, 3);
    await expect(embedder.embed(['a'])).rejects.toThrow(/HTTP 429.*rate limited/);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it('does not retry a 401 and never puts the API key in the error', async () => {
    const fetchFn = vi.fn(async () => errorResponse(401, 'Invalid authentication.'));
    const { embedder } = makeEmbedder(fetchFn as unknown as typeof fetch);
    const error = await embedder.embed(['a']).catch((e: Error) => e);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((error as Error).message).toContain('HTTP 401');
    expect((error as Error).message).not.toContain(KEY);
  });

  it('does not retry a 400', async () => {
    const fetchFn = vi.fn(async () => errorResponse(400, 'Batch size is too large'));
    await expect(
      makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(['a']),
    ).rejects.toThrow(/HTTP 400/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('retries network errors', async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(okResponse([{ index: 0, marker: 3 }]));
    const vectors = await makeEmbedder(fetchFn as unknown as typeof fetch).embedder.embed(['a']);
    expect(vectors[0]![0]).toBe(3);
  });

  it('copes with an error response that is not JSON', async () => {
    const fetchFn = vi.fn(async () => new Response('Bad gateway', { status: 502 }));
    await expect(
      makeEmbedder(fetchFn as unknown as typeof fetch, 2).embedder.embed(['a']),
    ).rejects.toThrow(/HTTP 502/);
  });
});
