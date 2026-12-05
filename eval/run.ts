/**
 * Command-line entry point.
 *
 *   npm run eval              offline fakes (no keys, no network)
 *   npm run eval -- --real    real Voyage embeddings and Anthropic answers
 *                             (needs VOYAGE_API_KEY and ANTHROPIC_API_KEY)
 *
 * Chunk size and the evidence threshold come from the same environment variables
 * as the service, so the evaluation measures the configuration you run. The
 * vector index is always in memory, even in `--real` mode, so evaluating never
 * writes to your Astra database.
 */
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';
import { createEmbedder, createLLM } from '../src/adapters/factory.ts';
import { loadConfig } from '../src/config/env.ts';
import { chunkDocument } from '../src/domain/chunker.ts';
import { CachingEmbedder } from './cachingEmbedder.ts';
import { loadDataset } from './dataset.ts';
import { runEvaluation } from './evaluate.ts';
import { formatReport } from './report.ts';

const useReal = process.argv.includes('--real');
const config = loadConfig();
const dataset = loadDataset();

let embedder;
let llm;
let label: string;
if (useReal) {
  if (!config.VOYAGE_API_KEY || !config.ANTHROPIC_API_KEY) {
    console.error('--real needs VOYAGE_API_KEY and ANTHROPIC_API_KEY (set them in .env).');
    process.exit(1);
  }
  const voyage = createEmbedder(config);
  embedder = new CachingEmbedder(voyage.adapter);
  llm = createLLM(config).adapter;
  label = `${voyage.label} + ${createLLM(config).label} (real services)`;
  // Embed every chunk and every question up front, one request each, instead of one
  // request per document or per use. This keeps rate-limited accounts working.
  const chunkOptions = {
    maxChars: config.CHUNK_MAX_CHARS,
    overlapChars: config.CHUNK_OVERLAP_CHARS,
  };
  const chunkTexts = [...dataset.tenants].flatMap(([tenantId, documents]) =>
    documents.flatMap((doc) =>
      chunkDocument(tenantId, doc.source, doc.content, chunkOptions).map((chunk) => chunk.text),
    ),
  );
  await embedder.embed(chunkTexts, 'document');
  await embedder.embed(
    dataset.questions.map((q) => q.question),
    'query',
  );
} else {
  embedder = new FakeEmbedder();
  llm = new FakeLLM();
  label =
    'FakeEmbedder (offline word hashing). It matches shared words only, so the vector numbers here check the pipeline, not semantic quality.';
}

const report = await runEvaluation(dataset, {
  embedder,
  llm,
  chunkOptions: { maxChars: config.CHUNK_MAX_CHARS, overlapChars: config.CHUNK_OVERLAP_CHARS },
  minVectorScore: config.MIN_VECTOR_SCORE,
});

console.log(formatReport(report, label));
