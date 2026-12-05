import { describe, expect, it } from 'vitest';
import { AnthropicLLM } from '../src/adapters/anthropic/anthropicLLM.ts';
import { createEmbedder, createLLM, createStore } from '../src/adapters/factory.ts';
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';
import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import { VoyageEmbedder } from '../src/adapters/voyage/voyageEmbedder.ts';
import { loadConfig } from '../src/config/env.ts';

describe('adapter factory', () => {
  it('uses the offline fakes when nothing is configured', async () => {
    const config = loadConfig({});
    expect(createEmbedder(config).adapter).toBeInstanceOf(FakeEmbedder);
    expect(createLLM(config).adapter).toBeInstanceOf(FakeLLM);
    expect((await createStore(config, 256)).adapter).toBeInstanceOf(InMemoryVectorStore);
  });

  it('uses Voyage when VOYAGE_API_KEY is set', () => {
    const embedder = createEmbedder(
      loadConfig({ VOYAGE_API_KEY: 'pa-x', VOYAGE_MODEL: 'voyage-4-lite' }),
    );
    expect(embedder.adapter).toBeInstanceOf(VoyageEmbedder);
    expect(embedder.label).toBe('Voyage voyage-4-lite');
  });

  it('uses Anthropic when ANTHROPIC_API_KEY is set', () => {
    const llm = createLLM(loadConfig({ ANTHROPIC_API_KEY: 'sk-x' }));
    expect(llm.adapter).toBeInstanceOf(AnthropicLLM);
    expect(llm.label).toBe('Anthropic claude-sonnet-5-5');
  });

  it('never puts a key into a label', () => {
    const config = loadConfig({ VOYAGE_API_KEY: 'pa-SECRET', ANTHROPIC_API_KEY: 'sk-SECRET' });
    const labels = [createEmbedder(config).label, createLLM(config).label].join(' ');
    expect(labels).not.toContain('SECRET');
  });
});
