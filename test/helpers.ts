/**
 * Shared test setup: builds the app wired to offline fakes and exposes them,
 * so tests can inspect the embedder, the store and the prompts sent to the LLM.
 */
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';
import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import type { ChunkOptions } from '../src/domain/chunker.ts';
import { createApp } from '../src/http/app.ts';
import { Writable } from 'node:stream';
import { pino } from 'pino';
import { AskService } from '../src/services/askService.ts';
import { BudgetService } from '../src/services/budgetService.ts';
import { IngestService } from '../src/services/ingestService.ts';
import { RetrievalService } from '../src/services/retrievalService.ts';
import type { FakeResponder } from '../src/adapters/fake/fakeLLM.ts';

/** Small chunks so tests can create multi-chunk documents with short text. */
export const TEST_CHUNK_OPTIONS: ChunkOptions = { maxChars: 200, overlapChars: 40 };

/** Similarity floor used in tests (matches the production default). */
export const TEST_MIN_VECTOR_SCORE = 0.3;

/** Settings a test can override. */
export interface TestContextOptions {
  /** Custom reply for the fake LLM. */
  readonly responder?: FakeResponder;
  /** Per-tenant requests per minute (default: effectively unlimited). */
  readonly requestsPerMinute?: number;
  /** Per-tenant daily token budget (default: effectively unlimited). */
  readonly dailyTokens?: number;
  /** Clock for the budget service (default: real time). */
  readonly now?: () => number;
}

/**
 * Creates fresh fakes and every service, plus an Express app.
 * Log lines are captured in `logLines` (JSON strings) instead of being printed.
 *
 * @param options - Optional overrides.
 */
export function createTestContext(options: TestContextOptions = {}) {
  const embedder = new FakeEmbedder();
  const store = new InMemoryVectorStore();
  const llm = new FakeLLM(options.responder);
  const budgetService = new BudgetService(
    {
      requestsPerMinute: options.requestsPerMinute ?? 1_000_000,
      dailyTokens: options.dailyTokens ?? 1_000_000_000,
    },
    options.now,
  );
  const ingestService = new IngestService(embedder, store, TEST_CHUNK_OPTIONS);
  const retrieval = new RetrievalService(embedder, store);
  const askService = new AskService(retrieval, llm, budgetService, {
    minVectorScore: TEST_MIN_VECTOR_SCORE,
  });

  const logLines: string[] = [];
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      logLines.push(String(chunk));
      callback();
    },
  });
  const logger = pino({ level: 'info' }, logStream);

  const app = createApp({ ingestService, askService, budgetService, logger });
  return {
    embedder,
    store,
    llm,
    ingestService,
    retrieval,
    askService,
    budgetService,
    logLines,
    app,
  };
}

/** Extracts every document id present in a prompt, in order. */
export function documentIdsIn(prompt: string): string[] {
  return [...prompt.matchAll(/<document id="([0-9a-f]+)"/g)].map((m) => m[1]!);
}
