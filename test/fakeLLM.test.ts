import { describe, expect, it } from 'vitest';
import { FakeLLM } from '../src/adapters/fake/fakeLLM.ts';

describe('FakeLLM', () => {
  it('records every request it receives', async () => {
    const llm = new FakeLLM();
    await llm.generate({ system: 's1', user: 'u1' });
    await llm.generate({ system: 's2', user: 'u2' });
    expect(llm.requests.map((r) => r.user)).toEqual(['u1', 'u2']);
  });

  it('uses the custom responder and reports token usage', async () => {
    const llm = new FakeLLM((request) => `echo: ${request.user}`);
    const response = await llm.generate({ system: 'be brief', user: 'hello' });
    expect(response.text).toBe('echo: hello');
    expect(response.inputTokens).toBeGreaterThan(0);
    expect(response.outputTokens).toBeGreaterThan(0);
  });
});
