/**
 * Question answering with citations and refusal.
 *
 * Flow: retrieve (tenant-scoped hybrid search) -> keep chunks with enough
 * evidence -> ask the model -> keep only citations that point at chunks we
 * actually supplied. When evidence is weak, or the answer cannot be tied to a
 * supplied chunk, we refuse instead of inventing an answer.
 */
import type { TenantId } from '../domain/types.ts';
import type { LLMClient } from '../ports/llmClient.ts';
import { buildPrompt, NOT_FOUND_ANSWER } from './askPrompt.ts';
import type { BudgetService } from './budgetService.ts';
import type { RetrievalService } from './retrievalService.ts';

/** Number of chunks retrieved and offered to the model. */
const TOP_K = 5;

/** A source the answer relies on. */
export interface Citation {
  readonly chunkId: string;
  readonly source: string;
  readonly section: string;
}

/** Result of one question. */
export interface AskResult {
  /** False when the documents do not contain the answer. */
  readonly found: boolean;
  /** The answer, or the refusal sentence when `found` is false. */
  readonly answer: string;
  /** Chunks the answer cites; empty when `found` is false. */
  readonly citations: Citation[];
}

/** Tunable settings. */
export interface AskOptions {
  /**
   * Minimum cosine similarity for a chunk to count as evidence. Depends on the
   * embedding model, so it is configurable and tuned with the evaluation (Phase 6).
   */
  readonly minVectorScore: number;
}

/** The refusal result (shared so every refusal path looks identical). */
const NOT_FOUND: AskResult = { found: false, answer: NOT_FOUND_ANSWER, citations: [] };

export class AskService {
  /**
   * @param retrieval - Tenant-scoped retrieval.
   * @param llm - Language model.
   * @param budget - Per-tenant token budget, checked and charged around each model call.
   * @param options - Evidence threshold.
   */
  constructor(
    private readonly retrieval: RetrievalService,
    private readonly llm: LLMClient,
    private readonly budget: BudgetService,
    private readonly options: AskOptions,
  ) {}

  /**
   * Answers a question from one tenant's documents.
   *
   * @param tenantId - Tenant whose documents may be used.
   * @param question - The question.
   * @returns The answer with citations, or a refusal.
   * @throws BudgetExceededError if the tenant's daily token budget is used up.
   */
  async ask(tenantId: TenantId, question: string): Promise<AskResult> {
    const hits = await this.retrieval.searchHybrid(tenantId, question, TOP_K);

    // Evidence = chunks whose semantic similarity clears the threshold. If there
    // are none we do not call the model at all (cheaper, and it cannot invent).
    const evidence = hits.filter((hit) => (hit.vectorScore ?? -1) >= this.options.minVectorScore);
    if (evidence.length === 0) return NOT_FOUND;

    const chunks = evidence.map((hit) => hit.chunk);
    // Over budget => BudgetExceededError (HTTP 429). Refusals above cost nothing.
    this.budget.assertTokensAvailable(tenantId);
    const response = await this.llm.generate(buildPrompt(question, chunks));
    this.budget.recordTokens(tenantId, response.inputTokens + response.outputTokens);
    const answer = response.text.trim();

    if (answer.toLowerCase().startsWith(NOT_FOUND_ANSWER.toLowerCase())) return NOT_FOUND;

    // Keep only ids the model was actually given; it cannot cite what it never saw.
    const citedIds = new Set(answer.match(/\b[0-9a-f]{16}\b/g) ?? []);
    const citations: Citation[] = chunks
      .filter((chunk) => citedIds.has(chunk.id))
      .map((chunk) => ({
        chunkId: chunk.id,
        source: chunk.metadata.source,
        section: chunk.metadata.section,
      }));

    // An answer with no valid citation cannot be verified, so we refuse it.
    if (citations.length === 0) return NOT_FOUND;

    return { found: true, answer, citations };
  }
}
