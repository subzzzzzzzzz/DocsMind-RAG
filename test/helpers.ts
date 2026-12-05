/**
 * Shared test setup: builds the app wired to offline fakes and exposes them,
 * so tests can inspect the embedder, the store and the prompts sent to the LLM.
 */
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';
import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import type { ChunkOptions } from '../src/domain/chunker.ts';
import { createApp } from '../src/http/app.ts';
import { AskService } from '../src/services/askService.ts';
import { IngestService } from '../src/services/ingestService.ts';
import { RetrievalService } from '../src/services/retrievalService.ts';
import type { FakeResponder } from '../src/adapters/fake/fakeLLM.ts';

/** Small chunks so tests can create multi-chunk documents with short text. */
export const TEST_CHUNK_OPTIONS: ChunkOptions = { maxChars: 200, overlapChars: 40 };

/** Similarity floor used in tests (matches the production default). */
export const TEST_MIN_VECTOR_SCORE = 0.3;

/**
 * Creates fresh fakes and every service, plus an Express app.
 *
 * @param responder - Optional custom reply for the fake LLM.
 */
export function createTestContext(responder?: FakeResponder) {
  const embedder = new FakeEmbedder();
  const store = new InMemoryVectorStore();
  const llm = new FakeLLM(responder);
  const ingestService = new IngestService(embedder, store, TEST_CHUNK_OPTIONS);
  const retrieval = new RetrievalService(embedder, store);
  const askService = new AskService(retrieval, llm, { minVectorScore: TEST_MIN_VECTOR_SCORE });
  const app = createApp({ ingestService, askService });
  return { embedder, store, llm, ingestService, retrieval, askService, app };
}

/** Extracts every document id present in a prompt, in order. */
export function documentIdsIn(prompt: string): string[] {
  return [...prompt.matchAll(/<document id="([0-9a-f]+)"/g)].map((m) => m[1]!);
}
