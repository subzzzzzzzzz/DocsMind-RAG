import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadDataset, type Dataset } from '../eval/dataset.ts';
import { runEvaluation, type EvaluationConfig } from '../eval/evaluate.ts';
import { formatReport } from '../eval/report.ts';
import { FakeEmbedder } from '../src/adapters/fake/fakeEmbedder.ts';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';

const CONFIG: EvaluationConfig = {
  embedder: new FakeEmbedder(),
  llm: new FakeLLM(),
  chunkOptions: { maxChars: 1000, overlapChars: 200 },
  minVectorScore: 0.3,
};

describe('evaluation dataset (requirements)', () => {
  const dataset = loadDataset();

  it('has at least 25 questions, including questions with no answer', () => {
    expect(dataset.questions.length).toBeGreaterThanOrEqual(25);
    expect(dataset.questions.filter((q) => q.expected === null).length).toBeGreaterThanOrEqual(5);
  });

  it('covers several tenants', () => {
    expect(dataset.tenants.size).toBeGreaterThanOrEqual(2);
  });

  it('only expects sections that exist (runEvaluation validates this)', async () => {
    await expect(runEvaluation(dataset, CONFIG)).resolves.toBeDefined();
  });
});

describe('runEvaluation', () => {
  it('produces sane retrieval metrics for all three strategies', async () => {
    const report = await runEvaluation(loadDataset(), CONFIG);
    for (const mode of ['vector', 'keyword', 'hybrid'] as const) {
      const m = report.retrieval[mode];
      for (const value of [m.recallAt1, m.recallAt3, m.recallAt5, m.mrr]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
      expect(m.recallAt1).toBeLessThanOrEqual(m.recallAt3);
      expect(m.recallAt3).toBeLessThanOrEqual(m.recallAt5);
    }
    // Regression guard (loose): the offline pipeline should find most answers.
    expect(report.retrieval.hybrid.recallAt5).toBeGreaterThanOrEqual(0.8);
  });

  it('accounts for every question exactly once in the answer outcomes', async () => {
    const dataset = loadDataset();
    const report = await runEvaluation(dataset, CONFIG);
    const a = report.answers;
    expect(a.correct + a.wrongSource + a.falseRefusal).toBe(report.answerableCount);
    expect(a.correctRefusal + a.invented).toBe(report.unanswerableCount);
    expect(report.answerableCount + report.unanswerableCount).toBe(dataset.questions.length);
  });

  it('reports groundedness for the answers it produced', async () => {
    const report = await runEvaluation(loadDataset(), CONFIG);
    expect(report.groundedness.answersChecked).toBeGreaterThan(0);
    expect(report.groundedness.ratio).toBeGreaterThanOrEqual(0.95);
  });

  it('is deterministic', async () => {
    const dataset = loadDataset();
    expect(await runEvaluation(dataset, CONFIG)).toEqual(await runEvaluation(dataset, CONFIG));
  });

  it('fails clearly when a question expects a section that is not indexed', async () => {
    const dataset: Dataset = {
      tenants: new Map([['t1', [{ source: 'a.md', content: '# A\n\n## Real\n\nsome text' }]]]),
      questions: [
        {
          id: 'q1',
          tenantId: 't1',
          question: 'anything',
          expected: { source: 'a.md', section: 'A > Missing' },
        },
      ],
    };
    await expect(runEvaluation(dataset, CONFIG)).rejects.toThrow(/q1.*not in the index/);
  });
});

describe('formatReport', () => {
  it('prints metrics, the bootstrap verdict and the threshold guidance', async () => {
    const text = formatReport(await runEvaluation(loadDataset(), CONFIG), 'test embedder');
    for (const expected of [
      'recall@1',
      'MRR',
      'hybrid vs vector',
      '95% CI',
      'MIN_VECTOR_SCORE',
      'claims grounded',
      'test embedder',
    ]) {
      expect(text).toContain(expected);
    }
  });
});

describe('loadDataset validation', () => {
  /** Writes a tiny dataset folder and returns its path. */
  function makeDataset(questions: unknown): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'docsmind-eval-'));
    mkdirSync(path.join(dir, 'corpus', 't1'), { recursive: true });
    writeFileSync(path.join(dir, 'corpus', 't1', 'a.md'), '# A\n\ntext');
    writeFileSync(path.join(dir, 'questions.json'), JSON.stringify(questions));
    return dir;
  }

  it('rejects a duplicate question id', () => {
    const q = { id: 'dup', tenantId: 't1', question: 'x', expected: null };
    expect(() => loadDataset(makeDataset([q, q]))).toThrow(/Duplicate question id/);
  });

  it('rejects a question that names an unknown tenant', () => {
    const q = { id: 'q', tenantId: 'ghost', question: 'x', expected: null };
    expect(() => loadDataset(makeDataset([q]))).toThrow(/unknown tenant/);
  });

  it('rejects a malformed question', () => {
    expect(() => loadDataset(makeDataset([{ id: 'q' }]))).toThrow();
  });
});
