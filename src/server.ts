/**
 * Process entry point: load config, wire services, start listening.
 *
 * Phase 2 wiring uses the offline fakes. Phase 7 swaps in the real adapters
 * (Voyage, Astra, Anthropic) based on configuration.
 */
import { FakeEmbedder } from './adapters/fake/fakeEmbedder.ts';
import { InMemoryVectorStore } from './adapters/fake/inMemoryVectorStore.ts';
import { loadConfig } from './config/env.ts';
import { createLogger } from './config/logger.ts';
import { createApp } from './http/app.ts';
import { IngestService } from './services/ingestService.ts';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);

const ingestService = new IngestService(new FakeEmbedder(), new InMemoryVectorStore(), {
  maxChars: config.CHUNK_MAX_CHARS,
  overlapChars: config.CHUNK_OVERLAP_CHARS,
});
const app = createApp({ ingestService });

app.listen(config.PORT, () => {
  logger.info({ port: config.PORT, store: config.STORE }, 'DocsMind listening');
});
