/**
 * Shared test setup: builds the app wired to offline fakes and exposes them,
 * so tests can inspect the embedder and the store.
 */
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import type { ChunkOptions } from '../src/domain/chunker.ts';
import { createApp } from '../src/http/app.ts';
import { IngestService } from '../src/services/ingestService.ts';

/** Small chunks so tests can create multi-chunk documents with short text. */
export const TEST_CHUNK_OPTIONS: ChunkOptions = { maxChars: 200, overlapChars: 40 };

/** Creates fresh fakes, an ingest service and an Express app. */
export function createTestContext() {
  const embedder = new FakeEmbedder();
  const store = new InMemoryVectorStore();
  const ingestService = new IngestService(embedder, store, TEST_CHUNK_OPTIONS);
  const app = createApp({ ingestService });
  return { embedder, store, ingestService, app };
}
