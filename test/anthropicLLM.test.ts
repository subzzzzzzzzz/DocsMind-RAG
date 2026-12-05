import { describe, expect, it, vi } from 'vitest';
import { AnthropicLLM, type MessagesClient } from '../src/adapters/anthropic/anthropicLLM.ts';

/** A stub client whose `messages.create` returns the given reply. */
function stubClient(reply: unknown) {
  const create = vi.fn(async () => reply);
  return { client: { messages: { create } } as unknown as MessagesClient, create };
}

const USAGE = { input_tokens: 120, output_tokens: 30 };

describe('AnthropicLLM', () => {
  it('sends model, system prompt and the user message', async () => {
    const { client, create } = stubClient({
      content: [{ type: 'text', text: 'hi' }],
      usage: USAGE,
    });
    await new AnthropicLLM(client, 'claude-test').generate({ system: 'SYS', user: 'USER' });
    expect(create).toHaveBeenCalledWith({
      model: 'claude-test',
      max_tokens: 1024,
      system: 'SYS',
      messages: [{ role: 'user', content: 'USER' }],
    });
  });

  it('returns the text and token usage', async () => {
    const { client } = stubClient({
      content: [{ type: 'text', text: 'Answer [abc]' }],
      usage: USAGE,
    });
    const response = await new AnthropicLLM(client, 'm').generate({ system: 's', user: 'u' });
    expect(response).toEqual({ text: 'Answer [abc]', inputTokens: 120, outputTokens: 30 });
  });

  it('joins text blocks and ignores other block types', async () => {
    const { client } = stubClient({
      content: [
        { type: 'thinking', thinking: 'hidden' },
        { type: 'text', text: 'Part one. ' },
        { type: 'text', text: 'Part two.' },
      ],
      usage: USAGE,
    });
    const response = await new AnthropicLLM(client, 'm').generate({ system: 's', user: 'u' });
    expect(response.text).toBe('Part one. Part two.');
  });

  it('lets SDK errors propagate to the caller', async () => {
    const create = vi.fn(async () => {
      throw new Error('overloaded');
    });
    const llm = new AnthropicLLM({ messages: { create } } as unknown as MessagesClient, 'm');
    await expect(llm.generate({ system: 's', user: 'u' })).rejects.toThrow('overloaded');
  });
});
