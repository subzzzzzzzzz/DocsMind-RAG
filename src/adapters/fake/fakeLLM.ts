/**
 * Offline LLM for tests and demos.
 *
 * It records every request it receives, so tests can assert exactly what was
 * sent to the model (for example, that no other tenant's text is in the prompt).
 */
import type { LLMClient, LLMRequest, LLMResponse } from '../../ports/llmClient.ts';

/** Computes the reply text from a request. */
export type FakeResponder = (request: LLMRequest) => string;

/**
 * Default reply: quotes the first sentence of the first <document> block and cites it.
 * Lets the offline demo give sensible, cited answers without a real model.
 *
 * @param request - The prompt built by `buildPrompt`.
 * @returns A cited sentence, or the refusal sentence if the prompt has no documents.
 */
function extractiveAnswer(request: LLMRequest): string {
  const match = /<document id="([^"]+)"[^>]*>\n([\s\S]*?)\n<\/document>/.exec(request.user);
  if (!match) return 'Not found in the documents.';
  // The prompt escapes text (`&gt;` for `>`); undo that so the demo answer reads naturally.
  const text = (match[2] ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
  const sentence = text.split(/(?<=[.!?])\s/)[0] ?? '';
  return `${sentence.slice(0, 300)} [${match[1]}]`;
}

/** Rough token estimate (about 4 characters per token); good enough for a fake. */
function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class FakeLLM implements LLMClient {
  /** Every request received, oldest first. */
  readonly requests: LLMRequest[] = [];

  /**
   * @param responder - Produces the reply; defaults to the extractive answer above.
   */
  constructor(private readonly responder: FakeResponder = extractiveAnswer) {}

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
