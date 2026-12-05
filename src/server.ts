/**
 * Process entry point: load config, wire services, start listening.
 *
 * The factory picks real or fake adapters from configuration (see `adapters/factory.ts`).
 */
import { createEmbedder, createLLM, createStore } from './adapters/factory.ts';
import { loadConfig } from './config/env.ts';
import { createLogger } from './config/logger.ts';
import { createApp } from './http/app.ts';
import { AskService } from './services/askService.ts';
import { BudgetService } from './services/budgetService.ts';
import { IngestService } from './services/ingestService.ts';
import { RetrievalService } from './services/retrievalService.ts';

const config = loadConfig();
const logger = createLogger(config.LOG_LEVEL);

const { adapter: embedder, label: embedderLabel } = createEmbedder(config);
const { adapter: llm, label: llmLabel } = createLLM(config);
const { adapter: store, label: storeLabel } = await createStore(config, embedder.dimensions);

const ingestService = new IngestService(embedder, store, {
  maxChars: config.CHUNK_MAX_CHARS,
  overlapChars: config.CHUNK_OVERLAP_CHARS,
});
const budgetService = new BudgetService({
  requestsPerMinute: config.REQUESTS_PER_MINUTE,
  dailyTokens: config.DAILY_TOKEN_BUDGET,
});
const askService = new AskService(new RetrievalService(embedder, store), llm, budgetService, {
  minVectorScore: config.MIN_VECTOR_SCORE,
});
const app = createApp({ ingestService, askService, budgetService, logger });

app.listen(config.PORT, () => {
  logger.info(
    { port: config.PORT, embedder: embedderLabel, llm: llmLabel, store: storeLabel },
    'DocsMind listening',
  );
});
