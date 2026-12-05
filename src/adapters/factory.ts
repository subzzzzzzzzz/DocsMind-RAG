/**
 * Chooses the real or fake implementation of each port from configuration.
 *
 *   VOYAGE_API_KEY set      -> VoyageEmbedder, otherwise FakeEmbedder
 *   ANTHROPIC_API_KEY set   -> AnthropicLLM,   otherwise FakeLLM
 *   STORE=astra             -> AstraVectorStore, otherwise InMemoryVectorStore
 *
 * With nothing configured everything runs offline.
 */
import type { Config } from '../config/env.ts';
import type { Embedder } from '../ports/embedder.ts';
import type { LLMClient } from '../ports/llmClient.ts';
import type { VectorStore } from '../ports/vectorStore.ts';
import { AnthropicLLM, createAnthropicClient } from './anthropic/anthropicLLM.ts';
import { AstraVectorStore } from './astra/astraVectorStore.ts';
import { FakeEmbedder } from './fake/fakeEmbedder.ts';
import { FakeLLM } from './fake/fakeLLM.ts';
import { InMemoryVectorStore } from './fake/inMemoryVectorStore.ts';
import { VoyageEmbedder } from './voyage/voyageEmbedder.ts';

/** An adapter together with a human-readable label (never contains secrets). */
export interface Described<T> {
  readonly adapter: T;
  readonly label: string;
}

/**
 * Creates the embedder: Voyage when a key is configured, otherwise the fake.
 *
 * @param config - Validated configuration.
 */
export function createEmbedder(config: Config): Described<Embedder> {
  if (config.VOYAGE_API_KEY) {
    return {
      adapter: new VoyageEmbedder({ apiKey: config.VOYAGE_API_KEY, model: config.VOYAGE_MODEL }),
      label: `Voyage ${config.VOYAGE_MODEL}`,
    };
  }
  return { adapter: new FakeEmbedder(), label: 'FakeEmbedder (offline)' };
}

/**
 * Creates the language model client: Anthropic when a key is configured, otherwise the fake.
 *
 * @param config - Validated configuration.
 */
export function createLLM(config: Config): Described<LLMClient> {
  if (config.ANTHROPIC_API_KEY) {
    return {
      adapter: new AnthropicLLM(
        createAnthropicClient(config.ANTHROPIC_API_KEY),
        config.ANTHROPIC_MODEL,
      ),
      label: `Anthropic ${config.ANTHROPIC_MODEL}`,
    };
  }
  return { adapter: new FakeLLM(), label: 'FakeLLM (offline)' };
}

/**
 * Creates the vector store: Astra when `STORE=astra`, otherwise in memory.
 *
 * @param config - Validated configuration (config validation guarantees the Astra credentials exist).
 * @param dimensions - Size of the vectors the embedder produces.
 */
export async function createStore(
  config: Config,
  dimensions: number,
): Promise<Described<VectorStore>> {
  if (config.STORE === 'astra') {
    const adapter = await AstraVectorStore.create({
      endpoint: config.ASTRA_DB_API_ENDPOINT!,
      token: config.ASTRA_DB_APPLICATION_TOKEN!,
      collectionName: config.ASTRA_COLLECTION,
      dimensions,
    });
    return { adapter, label: `Astra DB (${config.ASTRA_COLLECTION}_${dimensions})` };
  }
  return { adapter: new InMemoryVectorStore(), label: 'InMemoryVectorStore' };
}
