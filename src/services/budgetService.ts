/**
 * Per-tenant budgets: a request-rate limit and a daily LLM token budget.
 *
 * Purpose: one noisy tenant must not exhaust shared capacity or run up the model
 * bill for everyone. Counters are kept per tenant, so tenants never affect each
 * other. State is in memory (one process); a multi-instance deployment would move
 * the counters to a shared store such as Redis (see the design note).
 */
import type { TenantId } from '../domain/types.ts';

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** Limits applied to every tenant. */
export interface BudgetOptions {
  /** Maximum API requests per tenant in one minute. */
  readonly requestsPerMinute: number;
  /** Maximum LLM tokens (input + output) per tenant per UTC day. */
  readonly dailyTokens: number;
}

/** Thrown when a tenant is over a limit. The HTTP layer turns it into 429 + Retry-After. */
export class BudgetExceededError extends Error {
  /**
   * @param kind - Which limit was hit.
   * @param retryAfterSeconds - How long the client should wait before retrying.
   */
  constructor(
    readonly kind: 'requests' | 'tokens',
    readonly retryAfterSeconds: number,
  ) {
    super(kind === 'requests' ? 'Request rate limit exceeded' : 'Daily token budget exceeded');
    this.name = 'BudgetExceededError';
  }
}

export class BudgetService {
  /** tenant -> start of the current one-minute window and requests counted in it. */
  private readonly requestWindows = new Map<TenantId, { windowStart: number; count: number }>();
  /** tenant -> current UTC day number and tokens used in it. */
  private readonly tokenDays = new Map<TenantId, { day: number; used: number }>();

  /**
   * @param options - Limits.
   * @param now - Clock in milliseconds; injectable so tests control time.
   * @throws Error if a limit is not a positive integer.
   */
  constructor(
    private readonly options: BudgetOptions,
    private readonly now: () => number = Date.now,
  ) {
    if (!Number.isInteger(options.requestsPerMinute) || options.requestsPerMinute < 1) {
      throw new Error('requestsPerMinute must be a positive integer');
    }
    if (!Number.isInteger(options.dailyTokens) || options.dailyTokens < 1) {
      throw new Error('dailyTokens must be a positive integer');
    }
  }

  /**
   * Counts one request for the tenant (fixed one-minute window).
   *
   * A fixed window is simple to explain; its known weakness is that a client can
   * send up to twice the limit around a window boundary.
   *
   * @param tenantId - Tenant making the request.
   * @throws BudgetExceededError when the tenant already used its requests this minute.
   */
  consumeRequest(tenantId: TenantId): void {
    const now = this.now();
    const window = this.requestWindows.get(tenantId);
    if (!window || now - window.windowStart >= MINUTE_MS) {
      this.requestWindows.set(tenantId, { windowStart: now, count: 1 });
      return;
    }
    if (window.count >= this.options.requestsPerMinute) {
      const waitMs = window.windowStart + MINUTE_MS - now;
      throw new BudgetExceededError('requests', Math.max(1, Math.ceil(waitMs / 1000)));
    }
    window.count++;
  }

  /**
   * Checks that the tenant still has token budget today. Call BEFORE a model call.
   *
   * We cannot know a call's cost in advance, so the call that crosses the limit is
   * allowed to finish; the next one is refused.
   *
   * @param tenantId - Tenant about to use the model.
   * @throws BudgetExceededError when today's budget is used up.
   */
  assertTokensAvailable(tenantId: TenantId): void {
    if (this.tokensUsedToday(tenantId) >= this.options.dailyTokens) {
      const now = this.now();
      const nextMidnight = (Math.floor(now / DAY_MS) + 1) * DAY_MS;
      throw new BudgetExceededError('tokens', Math.ceil((nextMidnight - now) / 1000));
    }
  }

  /**
   * Charges tokens to the tenant. Call AFTER a model call with the real usage.
   *
   * @param tenantId - Tenant that used the model.
   * @param tokens - Input plus output tokens of the call.
   */
  recordTokens(tenantId: TenantId, tokens: number): void {
    const today = Math.floor(this.now() / DAY_MS);
    const entry = this.tokenDays.get(tenantId);
    if (!entry || entry.day !== today) {
      this.tokenDays.set(tenantId, { day: today, used: Math.max(0, tokens) });
    } else {
      entry.used += Math.max(0, tokens);
    }
  }

  /** Tokens the tenant has used in the current UTC day. */
  private tokensUsedToday(tenantId: TenantId): number {
    const entry = this.tokenDays.get(tenantId);
    return entry && entry.day === Math.floor(this.now() / DAY_MS) ? entry.used : 0;
  }
}
