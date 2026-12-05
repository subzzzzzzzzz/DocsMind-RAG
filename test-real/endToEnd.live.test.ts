import { afterAll, describe, expect, it } from 'vitest';
import { createAnthropicClient, AnthropicLLM } from '../src/adapters/anthropic/anthropicLLM.ts';
import { AstraVectorStore } from '../src/adapters/astra/astraVectorStore.ts';
import { VoyageEmbedder } from '../src/adapters/voyage/voyageEmbedder.ts';
import { AskService } from '../src/services/askService.ts';
import { BudgetService } from '../src/services/budgetService.ts';
import { IngestService } from '../src/services/ingestService.ts';
import { RetrievalService } from '../src/services/retrievalService.ts';
import {
  config,
  hasAnthropic,
  hasAstra,
  hasVoyage,
  patientVoyageOptions,
  temporaryCollectionName,
} from './helpers.ts';

const HELP =
  '# Account Help\n\n## Reset password\n\nTo reset your password open Settings, choose Security, then click Reset password. The link expires after 30 minutes.';
const SECRET = '# Payroll\n\n## Salary table\n\nThe zephyr salary table lives in vault seven.';

/** Full pipeline on the real services: Voyage + Astra + Anthropic. */
describe.skipIf(!(hasVoyage && hasAstra && hasAnthropic))('end to end (live)', () => {
  let store: AstraVectorStore | undefined;

  /** Builds the services lazily so skipped runs create nothing. */
  async function setup() {
    const embedder = new VoyageEmbedder({
      apiKey: config.VOYAGE_API_KEY!,
      model: config.VOYAGE_MODEL,
      ...patientVoyageOptions,
    });
    store ??= await AstraVectorStore.create({
      endpoint: config.ASTRA_DB_API_ENDPOINT!,
      token: config.ASTRA_DB_APPLICATION_TOKEN!,
      collectionName: temporaryCollectionName(),
      dimensions: embedder.dimensions,
    });
    const options = { maxChars: 1000, overlapChars: 200 };
    const ingest = new IngestService(embedder, store, options);
    const llm = new AnthropicLLM(
      createAnthropicClient(config.ANTHROPIC_API_KEY!),
      config.ANTHROPIC_MODEL,
    );
    const budget = new BudgetService({ requestsPerMinute: 1000, dailyTokens: 10_000_000 });
    const ask = new AskService(new RetrievalService(embedder, store), llm, budget, {
      minVectorScore: config.MIN_VECTOR_SCORE,
    });
    return { ingest, ask, embedder };
  }

  afterAll(async () => {
    await store?.collection.drop();
  });

  it('ingests, answers with a citation, refuses, isolates tenants and skips re-embedding', async () => {
    const { ingest, ask, embedder } = await setup();
    await ingest.ingestDocument('acme', 'help.md', HELP);
    await ingest.ingestDocument('globex', 'secret.md', SECRET);

    // A paraphrase with no shared keywords: only real embeddings can find it.
    const answered = await ask.ask('acme', 'I forgot my login credentials, how do I get back in?');
    expect(answered.found).toBe(true);
    expect(answered.citations[0]).toMatchObject({
      source: 'help.md',
      section: 'Account Help > Reset password',
    });

    // The other tenant's secret is unreachable, even when asked for by name.
    const crossTenant = await ask.ask('acme', 'Where does the zephyr salary table live?');
    expect(JSON.stringify(crossTenant)).not.toContain('vault seven');
    expect(JSON.stringify(crossTenant)).not.toContain('secret.md');

    // The right tenant can still read its own document.
    const own = await ask.ask('globex', 'Where does the zephyr salary table live?');
    expect(own.found).toBe(true);

    // Re-ingesting an unchanged document makes zero embedding calls (counted on a spy).
    let embedCalls = 0;
    const realEmbed = embedder.embed.bind(embedder);
    embedder.embed = async (texts, purpose) => {
      embedCalls++;
      return realEmbed(texts, purpose);
    };
    const options = { maxChars: 1000, overlapChars: 200 };
    const again = await new IngestService(embedder, store!, options).ingestDocument(
      'acme',
      'help.md',
      HELP,
    );
    expect(again.chunksAdded).toBe(0);
    expect(embedCalls).toBe(0);
  });
});
