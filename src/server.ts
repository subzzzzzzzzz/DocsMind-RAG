/**
 * Process entry point: load config, wire services, start listening.
 *
 * Current wiring uses the offline fakes. Phase 7 swaps in the real adapters
 * (Voyage, Astra, Anthropic) based on configuration.
 */
import { FakeLLM } from './adapters/fake/fakeLLM.ts';
import { FakeEmbedder } from './adapters/fake/fakeEmbedder.ts';
import { InMemoryVectorStore } from './adapters/fake/inMemoryVectorStore.ts';
import { loadConfig } from './config/env.ts';
import { createLogger } from './config/logger.ts';
import { createApp } from './http/app.ts';
import { AskService } from './services/askService.ts';
import { BudgetService } from './services/budgetService.ts';
import { IngestService } from './services/ingestService.ts';
import { RetrievalService } from './services/retrievalService.ts';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);

const embedder = new FakeEmbedder();
const store = new InMemoryVectorStore();

const ingestService = new IngestService(embedder, store, {
  maxChars: config.CHUNK_MAX_CHARS,
  overlapChars: config.CHUNK_OVERLAP_CHARS,
});
const budgetService = new BudgetService({
  requestsPerMinute: config.REQUESTS_PER_MINUTE,
  dailyTokens: config.DAILY_TOKEN_BUDGET,
});
const askService = new AskService(
  new RetrievalService(embedder, store),
  new FakeLLM(),
  budgetService,
  { minVectorScore: config.MIN_VECTOR_SCORE },
);
const app = createApp({ ingestService, askService, budgetService, logger });

app.listen(config.PORT, () => {
  logger.info({ port: config.PORT, store: config.STORE }, 'DocsMind listening');
});
