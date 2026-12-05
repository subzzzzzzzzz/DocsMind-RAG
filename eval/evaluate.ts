/**
 * Runs the whole evaluation: indexes the corpus, measures retrieval quality for
 * vector-only, keyword-only and hybrid search, measures answer/refusal behaviour,
 * checks groundedness, and bootstraps the hybrid-vs-others comparison.
 *
 * The embedder and LLM are parameters, so the same code evaluates the offline
 * fakes and (Phase 7) the real services.
 */
import { InMemoryVectorStore } from '../src/adapters/fake/inMemoryVectorStore.ts';
import type { ChunkOptions } from '../src/domain/chunker.ts';
import { checkGroundedness } from '../src/domain/groundedness.ts';
import type { Embedder } from '../src/ports/embedder.ts';
import type { LLMClient } from '../src/ports/llmClient.ts';
import { AskService } from '../src/services/askService.ts';
import { BudgetService } from '../src/services/budgetService.ts';
import { IngestService } from '../src/services/ingestService.ts';
import { RetrievalService } from '../src/services/retrievalService.ts';
import type { Dataset } from './dataset.ts';
import {
  findExpectedRank,
  meanReciprocalRank,
  median,
  recallAtK,
  reciprocalRank,
} from './metrics.ts';
import { pairedBootstrap, type BootstrapResult } from './stats.ts';

/** How deep each search is ranked when looking for the expected chunk. */
const RANKING_DEPTH = 10;

/** The three retrieval strategies being compared. */
export const SEARCH_MODES = ['vector', 'keyword', 'hybrid'] as const;
export type SearchMode = (typeof SEARCH_MODES)[number];

/** Everything the evaluation needs from the outside. */
export interface EvaluationConfig {
  readonly embedder: Embedder;
  readonly llm: LLMClient;
  readonly chunkOptions: ChunkOptions;
  /** Same evidence threshold the service uses. */
  readonly minVectorScore: number;
}

/** Retrieval quality of one strategy over the answerable questions. */
export interface RetrievalMetrics {
  readonly recallAt1: number;
  readonly recallAt3: number;
  readonly recallAt5: number;
  readonly mrr: number;
}

/** Rank of the expected chunk for one question under each strategy. */
export interface QuestionRanks {
  readonly questionId: string;
  readonly question: string;
  readonly ranks: Record<SearchMode, number | null>;
}

/** A pairwise comparison of two strategies on MRR. */
export interface Comparison {
  readonly name: string;
  readonly bootstrap: BootstrapResult;
}

/** How `/ask` behaved over all questions. */
export interface AnswerMetrics {
  /** Answerable, answered, and cited the expected section. */
  readonly correct: number;
  /** Answerable, answered, but cited a different section. */
  readonly wrongSource: number;
  /** Answerable but refused. */
  readonly falseRefusal: number;
  /** Unanswerable and refused (the right behaviour). */
  readonly correctRefusal: number;
  /** Unanswerable but answered anyway (an invention). */
  readonly invented: number;
}

/** Groundedness over all answers that were produced. */
export interface GroundednessSummary {
  readonly answersChecked: number;
  readonly claims: number;
  readonly groundedClaims: number;
  /** groundedClaims / claims (1 when there are no claims). */
  readonly ratio: number;
  readonly ungrounded: { questionId: string; claim: string; status: string }[];
}

/**
 * Best vector similarity per question, split by whether the question is answerable.
 * It shows whether one `MIN_VECTOR_SCORE` can separate answerable from unanswerable questions.
 */
export interface EvidenceScores {
  readonly answerableMin: number;
  readonly answerableMedian: number;
  readonly unanswerableMedian: number;
  readonly unanswerableMax: number;
  /** The threshold under test, for comparison. */
  readonly threshold: number;
}

/** The full evaluation result. */
export interface EvaluationReport {
  readonly answerableCount: number;
  readonly unanswerableCount: number;
  readonly retrieval: Record<SearchMode, RetrievalMetrics>;
  readonly perQuestion: QuestionRanks[];
  readonly comparisons: Comparison[];
  readonly answers: AnswerMetrics;
  readonly evidence: EvidenceScores;
  readonly groundedness: GroundednessSummary;
}

/**
 * Runs the evaluation.
 *
 * @param dataset - Corpus and questions.
 * @param config - Embedder, LLM and settings under test.
 * @returns Metrics and comparisons.
 * @throws Error if a question expects a section that does not exist in the index
 *   (a dataset mistake that would silently lower every score).
 */
export async function runEvaluation(
  dataset: Dataset,
  config: EvaluationConfig,
): Promise<EvaluationReport> {
  const store = new InMemoryVectorStore();
  const ingest = new IngestService(config.embedder, store, config.chunkOptions);
  for (const [tenantId, documents] of dataset.tenants) {
    for (const document of documents) {
      await ingest.ingestDocument(tenantId, document.source, document.content);
    }
  }
  const retrieval = new RetrievalService(config.embedder, store);
  // Effectively unlimited: the evaluation must not trip the budgets.
  const budget = new BudgetService({ requestsPerMinute: 1_000_000, dailyTokens: 2_000_000_000 });
  const ask = new AskService(retrieval, config.llm, budget, {
    minVectorScore: config.minVectorScore,
  });

  const perQuestion: QuestionRanks[] = [];
  let correct = 0;
  let wrongSource = 0;
  let falseRefusal = 0;
  let correctRefusal = 0;
  let invented = 0;
  const groundedness = { answersChecked: 0, claims: 0, groundedClaims: 0 };
  const ungrounded: GroundednessSummary['ungrounded'] = [];
  const answerableTopScores: number[] = [];
  const unanswerableTopScores: number[] = [];

  for (const item of dataset.questions) {
    const tenantChunks = await store.listChunks(item.tenantId);

    if (item.expected) {
      const expected = item.expected;
      if (
        !tenantChunks.some(
          (c) => c.metadata.source === expected.source && c.metadata.section === expected.section,
        )
      ) {
        throw new Error(
          `Question ${item.id} expects "${expected.source}" > "${expected.section}", which is not in the index`,
        );
      }
      const [vector, keyword, hybrid] = await Promise.all([
        retrieval.searchVector(item.tenantId, item.question, RANKING_DEPTH),
        retrieval.searchKeyword(item.tenantId, item.question, RANKING_DEPTH),
        retrieval.searchHybrid(item.tenantId, item.question, RANKING_DEPTH),
      ]);
      perQuestion.push({
        questionId: item.id,
        question: item.question,
        ranks: {
          vector: findExpectedRank(vector, expected),
          keyword: findExpectedRank(keyword, expected),
          hybrid: findExpectedRank(hybrid, expected),
        },
      });
    }

    const [topHit] = await retrieval.searchVector(item.tenantId, item.question, 1);
    (item.expected ? answerableTopScores : unanswerableTopScores).push(topHit?.score ?? 0);

    const result = await ask.ask(item.tenantId, item.question);
    if (item.expected === null) {
      if (result.found) invented++;
      else correctRefusal++;
    } else if (!result.found) {
      falseRefusal++;
    } else if (
      result.citations.some(
        (c) => c.source === item.expected!.source && c.section === item.expected!.section,
      )
    ) {
      correct++;
    } else {
      wrongSource++;
    }

    if (result.found) {
      const check = checkGroundedness(result.answer, tenantChunks);
      groundedness.answersChecked++;
      groundedness.claims += check.claims.length;
      groundedness.groundedClaims += check.groundedClaims;
      for (const claim of check.claims) {
        if (claim.status !== 'grounded') {
          ungrounded.push({ questionId: item.id, claim: claim.claim, status: claim.status });
        }
      }
    }
  }

  const retrievalMetrics = {} as Record<SearchMode, RetrievalMetrics>;
  for (const mode of SEARCH_MODES) {
    const ranks = perQuestion.map((q) => q.ranks[mode]);
    retrievalMetrics[mode] = {
      recallAt1: recallAtK(ranks, 1),
      recallAt3: recallAtK(ranks, 3),
      recallAt5: recallAtK(ranks, 5),
      mrr: meanReciprocalRank(ranks),
    };
  }

  const scores = (mode: SearchMode): number[] =>
    perQuestion.map((q) => reciprocalRank(q.ranks[mode]));
  const comparisons: Comparison[] = [
    { name: 'hybrid vs vector', bootstrap: pairedBootstrap(scores('hybrid'), scores('vector')) },
    { name: 'hybrid vs keyword', bootstrap: pairedBootstrap(scores('hybrid'), scores('keyword')) },
  ];

  return {
    answerableCount: perQuestion.length,
    unanswerableCount: dataset.questions.length - perQuestion.length,
    retrieval: retrievalMetrics,
    perQuestion,
    comparisons,
    answers: { correct, wrongSource, falseRefusal, correctRefusal, invented },
    evidence: {
      answerableMin: Math.min(...answerableTopScores),
      answerableMedian: median(answerableTopScores),
      unanswerableMedian: median(unanswerableTopScores),
      unanswerableMax: Math.max(...unanswerableTopScores),
      threshold: config.minVectorScore,
    },
    groundedness: {
      ...groundedness,
      ratio: groundedness.claims === 0 ? 1 : groundedness.groundedClaims / groundedness.claims,
      ungrounded,
    },
  };
}
