/**
 * Real embeddings from Voyage AI (https://docs.voyageai.com/reference/embeddings-api).
 *
 * Plain `fetch` against `POST https://api.voyageai.com/v1/embeddings`:
 *   headers  Authorization: Bearer <key>, content-type: application/json
 *   body     { input: string[], model, input_type: "document" | "query" }
 *   response { data: [{ embedding: number[], index }], usage: { total_tokens } }
 * Limits: at most 1000 texts per request. We send 128 at a time to stay far below
 * the per-request token limit. Rate limits (429) and server errors are retried.
 */
import { z } from 'zod';
import type { EmbedPurpose, Embedder } from '../../ports/embedder.ts';

const ENDPOINT = 'https://api.voyageai.com/v1/embeddings';
/** Texts per request. */
const BATCH_SIZE = 128;
/** Status codes worth retrying: rate limited and temporary server problems. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/** Settings for the Voyage client. */
export interface VoyageOptions {
  /** API key (never logged or put in error messages). */
  readonly apiKey: string;
  /** Model name, e.g. `voyage-4` (default output size 1024). */
  readonly model: string;
  /** Total attempts per request including the first (default 5). */
  readonly maxAttempts?: number;
  /** First retry delay in ms; doubles each attempt (default 2000). */
  readonly baseDelayMs?: number;
  /** Per-request timeout in ms (default 30000). */
  readonly timeoutMs?: number;
  /** Injectable for tests. */
  readonly fetchFn?: typeof fetch;
  /** Injectable for tests so retries do not really wait. */
  readonly sleep?: (ms: number) => Promise<void>;
}

/** Shape of a successful response (only the fields we use). */
const responseSchema = z.object({
  data: z.array(z.object({ embedding: z.array(z.number()), index: z.number().int() })),
});

/** Shape of an error body: `{ "detail": "message" }`. */
const errorSchema = z.object({ detail: z.string() });

/** Default output size of the Voyage 4 series models. */
const DEFAULT_DIMENSIONS = 1024;

export class VoyageEmbedder implements Embedder {
  readonly dimensions = DEFAULT_DIMENSIONS;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly timeoutMs: number;

  /**
   * @param options - API key, model and optional tuning.
   */
  constructor(private readonly options: VoyageOptions) {
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxAttempts = options.maxAttempts ?? 5;
    this.baseDelayMs = options.baseDelayMs ?? 2000;
    this.timeoutMs = options.timeoutMs ?? 30_000;
  }

  /** @inheritdoc */
  async embed(texts: readonly string[], purpose: EmbedPurpose = 'document'): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += BATCH_SIZE) {
      vectors.push(...(await this.embedBatch(texts.slice(start, start + BATCH_SIZE), purpose)));
    }
    return vectors;
  }

  /**
   * Embeds one batch, retrying temporary failures with exponential backoff.
   *
   * @param batch - Up to `BATCH_SIZE` texts.
   * @param purpose - Document or query.
   * @returns Vectors in input order.
   * @throws Error with the HTTP status and Voyage's message (never the API key).
   */
  private async embedBatch(batch: readonly string[], purpose: EmbedPurpose): Promise<number[][]> {
    let lastError = new Error('Voyage embeddings request failed');
    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      if (attempt > 0) await this.sleep(this.baseDelayMs * 2 ** (attempt - 1));
      try {
        const response = await this.fetchFn(ENDPOINT, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ input: batch, model: this.options.model, input_type: purpose }),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        if (response.ok) return this.parse(await response.json(), batch.length);

        const detail = errorSchema.safeParse(await response.json().catch(() => null));
        lastError = new Error(
          `Voyage embeddings request failed (HTTP ${response.status})${detail.success ? `: ${detail.data.detail}` : ''}`,
        );
        if (!RETRYABLE_STATUS.has(response.status)) throw lastError;
      } catch (error) {
        // Network errors and timeouts are retried; a non-retryable HTTP error is rethrown.
        if (error === lastError) throw error;
        lastError = new Error(
          `Voyage embeddings request failed: ${error instanceof Error ? error.message : 'network error'}`,
        );
      }
    }
    throw lastError;
  }

  /**
   * Validates a response body and returns the vectors in input order.
   *
   * @param body - Parsed JSON.
   * @param expectedCount - Number of texts that were sent.
   * @throws Error if the shape, the count or the vector size is not what we expect.
   */
  private parse(body: unknown, expectedCount: number): number[][] {
    const parsed = responseSchema.safeParse(body);
    if (!parsed.success) throw new Error('Voyage returned an unexpected response shape');
    if (parsed.data.data.length !== expectedCount) {
      throw new Error(
        `Voyage returned ${parsed.data.data.length} embeddings for ${expectedCount} texts`,
      );
    }
    const ordered = [...parsed.data.data].sort((a, b) => a.index - b.index);
    for (const item of ordered) {
      if (item.embedding.length !== this.dimensions) {
        throw new Error(
          `Voyage returned a ${item.embedding.length}-dimension vector, expected ${this.dimensions}`,
        );
      }
    }
    return ordered.map((item) => item.embedding);
  }
}
