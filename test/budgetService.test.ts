import { describe, expect, it } from 'vitest';
import { BudgetExceededError, BudgetService } from '../src/services/budgetService.ts';

/** A controllable clock. */
function clock(start = Date.UTC(2026, 0, 1, 12, 0, 0)) {
  let now = start;
  return { now: () => now, advance: (ms: number) => (now += ms) };
}

describe('BudgetService: request rate', () => {
  it('allows up to the limit and then refuses with a retry delay', () => {
    const budget = new BudgetService({ requestsPerMinute: 3, dailyTokens: 1000 }, clock().now);
    for (let i = 0; i < 3; i++) budget.consumeRequest('t1');
    try {
      budget.consumeRequest('t1');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(BudgetExceededError);
      const err = error as BudgetExceededError;
      expect(err.kind).toBe('requests');
      expect(err.retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect(err.retryAfterSeconds).toBeLessThanOrEqual(60);
    }
  });

  it('allows requests again after the minute passes', () => {
    const time = clock();
    const budget = new BudgetService({ requestsPerMinute: 1, dailyTokens: 1000 }, time.now);
    budget.consumeRequest('t1');
    expect(() => budget.consumeRequest('t1')).toThrow(BudgetExceededError);
    time.advance(60_000);
    expect(() => budget.consumeRequest('t1')).not.toThrow();
  });

  it('reports the remaining wait in Retry-After', () => {
    const time = clock();
    const budget = new BudgetService({ requestsPerMinute: 1, dailyTokens: 1000 }, time.now);
    budget.consumeRequest('t1');
    time.advance(45_000);
    try {
      budget.consumeRequest('t1');
    } catch (error) {
      expect((error as BudgetExceededError).retryAfterSeconds).toBe(15);
    }
  });

  it('keeps tenants independent', () => {
    const budget = new BudgetService({ requestsPerMinute: 1, dailyTokens: 1000 }, clock().now);
    budget.consumeRequest('noisy');
    expect(() => budget.consumeRequest('noisy')).toThrow(BudgetExceededError);
    expect(() => budget.consumeRequest('quiet')).not.toThrow();
  });
});

describe('BudgetService: daily tokens', () => {
  it('allows calls while under budget and refuses once it is used up', () => {
    const budget = new BudgetService({ requestsPerMinute: 10, dailyTokens: 100 }, clock().now);
    expect(() => budget.assertTokensAvailable('t1')).not.toThrow();
    budget.recordTokens('t1', 60);
    expect(() => budget.assertTokensAvailable('t1')).not.toThrow();
    budget.recordTokens('t1', 60); // crosses the limit: that call was allowed to finish
    expect(() => budget.assertTokensAvailable('t1')).toThrow(BudgetExceededError);
  });

  it('counts tokens per tenant', () => {
    const budget = new BudgetService({ requestsPerMinute: 10, dailyTokens: 100 }, clock().now);
    budget.recordTokens('noisy', 500);
    expect(() => budget.assertTokensAvailable('noisy')).toThrow(BudgetExceededError);
    expect(() => budget.assertTokensAvailable('quiet')).not.toThrow();
  });

  it('resets at the next UTC day and Retry-After points at midnight', () => {
    const time = clock(Date.UTC(2026, 0, 1, 23, 0, 0)); // one hour before midnight
    const budget = new BudgetService({ requestsPerMinute: 10, dailyTokens: 100 }, time.now);
    budget.recordTokens('t1', 100);
    try {
      budget.assertTokensAvailable('t1');
      expect.unreachable('should have thrown');
    } catch (error) {
      const err = error as BudgetExceededError;
      expect(err.kind).toBe('tokens');
      expect(err.retryAfterSeconds).toBe(3600);
    }
    time.advance(3600_000);
    expect(() => budget.assertTokensAvailable('t1')).not.toThrow();
  });

  it('ignores negative token counts', () => {
    const budget = new BudgetService({ requestsPerMinute: 10, dailyTokens: 100 }, clock().now);
    budget.recordTokens('t1', -50);
    expect(() => budget.assertTokensAvailable('t1')).not.toThrow();
  });
});

describe('BudgetService: configuration', () => {
  it('rejects non-positive limits', () => {
    expect(() => new BudgetService({ requestsPerMinute: 0, dailyTokens: 10 })).toThrow();
    expect(() => new BudgetService({ requestsPerMinute: 10, dailyTokens: 0 })).toThrow();
  });
});
