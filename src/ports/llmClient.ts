/**
 * Port: generates text from a language model.
 *
 * Implementations: `FakeLLM` (offline) and, in Phase 7, `AnthropicLLM`.
 */

/** What we send to the model. */
export interface LLMRequest {
  /** Trusted instructions written by us. */
  readonly system: string;
  /** The user turn: the question plus retrieved context (untrusted data). */
  readonly user: string;
}

/** What the model returns. */
export interface LLMResponse {
  readonly text: string;
  /** Tokens consumed; the budget service (Phase 5) charges these to the tenant. */
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface LLMClient {
  /**
   * Generates a completion.
   *
   * @param request - System and user messages.
   * @returns The generated text and token usage.
   */
  generate(request: LLMRequest): Promise<LLMResponse>;
}
