import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createTestContext } from './helpers.ts';

const DOC = { source: 'help.md', content: '# Passwords\n\nTo reset your password open Settings.' };
const QUESTION = { question: 'how do I reset my password' };

describe('HTTP budgets: request rate', () => {
  it('answers 429 with Retry-After once the minute limit is used', async () => {
    const { app } = createTestContext({ requestsPerMinute: 2 });
    await request(app).post('/tenants/acme/documents').send(DOC);
    await request(app).post('/tenants/acme/ask').send(QUESTION);

    const response = await request(app).post('/tenants/acme/ask').send(QUESTION);

    expect(response.status).toBe(429);
    expect(response.headers['retry-after']).toMatch(/^\d+$/);
    expect(response.body.error.code).toBe('rate_limited');
    expect(response.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('limits one tenant without affecting another', async () => {
    const { app } = createTestContext({ requestsPerMinute: 1 });
    await request(app).post('/tenants/noisy/ask').send(QUESTION);
    expect((await request(app).post('/tenants/noisy/ask').send(QUESTION)).status).toBe(429);
    expect((await request(app).post('/tenants/quiet/ask').send(QUESTION)).status).toBe(200);
  });

  it('recovers after the window passes', async () => {
    let now = Date.UTC(2026, 0, 1);
    const { app } = createTestContext({ requestsPerMinute: 1, now: () => now });
    await request(app).post('/tenants/acme/ask').send(QUESTION);
    expect((await request(app).post('/tenants/acme/ask').send(QUESTION)).status).toBe(429);
    now += 61_000;
    expect((await request(app).post('/tenants/acme/ask').send(QUESTION)).status).toBe(200);
  });

  it('does not count invalid tenant ids against any budget', async () => {
    const { app, budgetService } = createTestContext({ requestsPerMinute: 1 });
    const response = await request(app).post('/tenants/bad!id/ask').send(QUESTION);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('invalid_tenant');
    expect(() => budgetService.consumeRequest('bad!id')).not.toThrow();
  });
});

describe('HTTP budgets: daily tokens', () => {
  it('answers 429 token_budget_exceeded once the daily budget is used up', async () => {
    // Tiny budget: the first model call uses it all.
    const { app } = createTestContext({ dailyTokens: 1 });
    await request(app).post('/tenants/acme/documents').send(DOC);

    const first = await request(app).post('/tenants/acme/ask').send(QUESTION);
    expect(first.status).toBe(200);
    expect(first.body.found).toBe(true);

    const second = await request(app).post('/tenants/acme/ask').send(QUESTION);
    expect(second.status).toBe(429);
    expect(second.body.error.code).toBe('token_budget_exceeded');
    expect(Number(second.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('still answers refusals (no model call, no tokens) when the budget is used up', async () => {
    const { app } = createTestContext({ dailyTokens: 1 });
    await request(app).post('/tenants/acme/documents').send(DOC);
    await request(app).post('/tenants/acme/ask').send(QUESTION); // uses the budget

    const response = await request(app)
      .post('/tenants/acme/ask')
      .send({ question: 'what is the airspeed of a swallow' });

    expect(response.status).toBe(200);
    expect(response.body.found).toBe(false);
  });

  it('keeps token budgets separate per tenant', async () => {
    const { app } = createTestContext({ dailyTokens: 1 });
    await request(app).post('/tenants/noisy/documents').send(DOC);
    await request(app).post('/tenants/quiet/documents').send(DOC);
    await request(app).post('/tenants/noisy/ask').send(QUESTION);

    expect((await request(app).post('/tenants/noisy/ask').send(QUESTION)).status).toBe(429);
    expect((await request(app).post('/tenants/quiet/ask').send(QUESTION)).status).toBe(200);
  });
});
