/**
 * Command-line entry point: `npm run eval`.
 *
 * Runs the evaluation with the offline fakes (no keys, no network) and prints the
 * report. Chunk size and the evidence threshold come from the same environment
 * variables as the service, so the evaluation measures the configuration you run.
 */
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';
import { loadConfig } from '../src/config/env.ts';
import { loadDataset } from './dataset.ts';
import { runEvaluation } from './evaluate.ts';
import { formatReport } from './report.ts';

const config = loadConfig();
const report = await runEvaluation(loadDataset(), {
  embedder: new FakeEmbedder(),
  llm: new FakeLLM(),
  chunkOptions: { maxChars: config.CHUNK_MAX_CHARS, overlapChars: config.CHUNK_OVERLAP_CHARS },
  minVectorScore: config.MIN_VECTOR_SCORE,
});

console.log(
  formatReport(
    report,
    'FakeEmbedder (offline word hashing). It matches shared words only, so the vector numbers here check the pipeline, not semantic quality.',
  ),
);
