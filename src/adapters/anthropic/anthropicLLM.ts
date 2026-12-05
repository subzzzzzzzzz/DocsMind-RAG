/**
 * Real answers from Anthropic's Messages API, through the official SDK
 * (`client.messages.create`). Token usage comes from `response.usage`
 * (`input_tokens`, `output_tokens`) and is charged to the tenant's budget.
 */
import Anthropic from '@anthropic-ai/sdk';
import type { LLMClient, LLMRequest, LLMResponse } from '../../ports/llmClient.ts';

/** Upper bound for one answer; our answers are short and cited. */
const MAX_OUTPUT_TOKENS = 1024;
/** Give up on a call after this long (the SDK default is 10 minutes). */
const TIMEOUT_MS = 60_000;

/** The only part of the SDK we use, so tests can pass a stub. */
export type MessagesClient = Pick<Anthropic, 'messages'>;

/** Settings for the Anthropic adapter. */
export interface AnthropicOptions {
  /** API key (never logged). */
  readonly apiKey: string;
  /** Model id, e.g. `claude-sonnet-5-5`. */
  readonly model: string;
}

/**
 * Creates the SDK client with a bounded timeout.
 *
 * @param apiKey - Anthropic API key.
 * @returns A client usable by `AnthropicLLM`.
 */
export function createAnthropicClient(apiKey: string): MessagesClient {
  return new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 2 });
}

export class AnthropicLLM implements LLMClient {
  /**
   * @param client - SDK client (or a test stub).
   * @param model - Model id.
   */
  constructor(
    private readonly client: MessagesClient,
    private readonly model: string,
  ) {}

  /** @inheritdoc */
  async generate(request: LLMRequest): Promise<LLMResponse> {
    const message = await this.client.messages.create({
      model: this.model,
      max_tokens: MAX_OUTPUT_TOKENS,
      system: request.system,
      messages: [{ role: 'user', content: request.user }],
    });

    // The reply is a list of blocks; keep only the text ones.
    const text = message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');

    return {
      text,
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
    };
  }
}
