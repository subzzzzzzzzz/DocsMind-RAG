/**
 * Offline LLM for tests and demos.
 *
 * It records every request it receives, so tests can assert exactly what was
 * sent to the model (for example, that no other tenant's text is in the prompt).
 */
import type { LLMClient, LLMRequest, LLMResponse } from '../../ports/llmClient.ts';

/** Computes the reply text from a request. */
export type FakeResponder = (request: LLMRequest) => string;

/** Rough token estimate (about 4 characters per token); good enough for a fake. */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class FakeLLM implements LLMClient {
  /** Every request received, oldest first. */
  readonly requests: LLMRequest[] = [];

  /**
   * @param responder - Produces the reply; defaults to a fixed sentence.
   */
  constructor(private readonly responder: FakeResponder = () => 'Fake answer.') {}

  /** @inheritdoc */
  async generate(request: LLMRequest): Promise<LLMResponse> {
    this.requests.push(request);
    const text = this.responder(request);
    return {
      text,
      inputTokens: estimateTokens(request.system + request.user),
      outputTokens: estimateTokens(text),
    };
  }
}
