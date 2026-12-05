/**
 * Turns an `EvaluationReport` into the text printed by `npm run eval`.
 */
import type { EvaluationReport, SearchMode } from './evaluate.ts';
import { SEARCH_MODES } from './evaluate.ts';

/** Formats a fraction as a fixed-width number, e.g. `0.833`. */
function num(value: number): string {
  return value.toFixed(3).padStart(6);
}

/** Formats a signed difference, e.g. `+0.042`. */
function signed(value: number): string {
  return `${value >= 0 ? '+' : ''}${value.toFixed(3)}`;
}

/**
 * Renders the report.
 *
 * @param report - Evaluation result.
 * @param embedderLabel - Short description of the embedder used (printed with a caveat).
 * @returns Multi-line text.
 */
export function formatReport(report: EvaluationReport, embedderLabel: string): string {
  const lines: string[] = [];
  const out = (line = ''): void => void lines.push(line);

  out(`DocsMind evaluation`);
  out(`Embedder: ${embedderLabel}`);
  out(
    `Questions: ${report.answerableCount} answerable + ${report.unanswerableCount} unanswerable = ${
      report.answerableCount + report.unanswerableCount
    }`,
  );
  out();

  out('Retrieval quality (answerable questions)');
  out('  mode      recall@1  recall@3  recall@5     MRR');
  for (const mode of SEARCH_MODES) {
    const m = report.retrieval[mode];
    out(
      `  ${mode.padEnd(8)}  ${num(m.recallAt1)}    ${num(m.recallAt3)}    ${num(m.recallAt5)}  ${num(m.mrr)}`,
    );
  }
  out();

  out('Is the difference real or noise? (paired bootstrap on per-question reciprocal rank)');
  for (const { name, bootstrap: b } of report.comparisons) {
    out(
      `  ${name.padEnd(18)} MRR diff ${signed(b.meanDifference)}  95% CI [${signed(b.lower)}, ${signed(b.upper)}]  ` +
        `wins/ties/losses ${b.wins}/${b.ties}/${b.losses}`,
    );
    out(
      b.significant
        ? '    -> the interval excludes 0: the difference is unlikely to be noise.'
        : '    -> the interval contains 0: with this many questions we cannot tell them apart.',
    );
  }
  out();

  const a = report.answers;
  out('Answers from POST /ask');
  out(
    `  answerable:   ${a.correct} correct, ${a.wrongSource} wrong source, ${a.falseRefusal} wrongly refused`,
  );
  out(
    `  unanswerable: ${a.correctRefusal} correctly refused, ${a.invented} answered anyway (invention)`,
  );
  out();

  const ev = report.evidence;
  out('Choosing MIN_VECTOR_SCORE (best vector similarity per question)');
  out(
    `  answerable:   min ${num(ev.answerableMin)}  median ${num(ev.answerableMedian)}
  unanswerable: median ${num(ev.unanswerableMedian)}  max ${num(ev.unanswerableMax)}
  current threshold: ${ev.threshold}`,
  );
  out(
    ev.answerableMin > ev.unanswerableMax
      ? `  -> any threshold between ${ev.unanswerableMax.toFixed(2)} and ${ev.answerableMin.toFixed(2)} separates every question.`
      : '  -> the ranges overlap: no single threshold separates all questions, so some answerable questions will be refused or some unanswerable ones answered.',
  );
  out();

  const g = report.groundedness;
  out('Groundedness (each claim must cite a chunk and be supported by it)');
  out(
    `  ${g.groundedClaims}/${g.claims} claims grounded (${(g.ratio * 100).toFixed(1)}%) across ${g.answersChecked} answers`,
  );
  for (const u of g.ungrounded) out(`  - ${u.questionId} [${u.status}]: ${u.claim.slice(0, 100)}`);
  out();

  const misses = report.perQuestion.filter((q) => q.ranks.hybrid === null || q.ranks.hybrid > 5);
  out(`Hybrid misses (expected chunk not in top 5): ${misses.length}`);
  for (const q of misses) {
    const ranks = (['vector', 'keyword', 'hybrid'] as SearchMode[])
      .map((mode) => `${mode}=${q.ranks[mode] ?? '-'}`)
      .join(' ');
    out(`  - ${q.questionId}: "${q.question}"  (${ranks})`);
  }
  return lines.join('\n');
}
