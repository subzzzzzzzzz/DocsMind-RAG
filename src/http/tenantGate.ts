/**
 * Gate for every `/tenants/:tenantId/...` route.
 *
 * 1. Validates the tenant id FIRST, so junk ids are rejected before they can be
 *    stored as budget keys or written to logs.
 * 2. Counts the request against the tenant's per-minute budget.
 *
 * Routes mounted after this gate can rely on `req.params.tenantId` being valid.
 */
import type { RequestHandler } from 'express';
import { BudgetService } from '../services/budgetService.ts';
import { sendError } from './errors.ts';
import { formatIssues, tenantIdSchema } from './validation.ts';

/**
 * Creates the tenant gate middleware.
 *
 * @param budget - Budget service used for the request-rate limit.
 * @returns Express middleware.
 */
export function createTenantGate(budget: BudgetService): RequestHandler {
  return (req, res, next) => {
    const tenantId = tenantIdSchema.safeParse(req.params.tenantId);
    if (!tenantId.success) {
      sendError(res, 400, 'invalid_tenant', 'Invalid tenant id', formatIssues(tenantId.error));
      return;
    }
    res.locals.tenantId = tenantId.data;
    // Throws BudgetExceededError when over the limit; the error handler answers 429.
    budget.consumeRequest(tenantId.data);
    next();
  };
}
