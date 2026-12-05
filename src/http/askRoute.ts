/**
 * Route: ask a question.
 *
 * POST /tenants/:tenantId/ask  { "question": "How do I reset my password?" }
 */
import { Router } from 'express';
import type { AskService } from '../services/askService.ts';
import { sendError } from './errors.ts';
import { askBodySchema, formatIssues, tenantIdSchema } from './validation.ts';

/**
 * Creates the ask router.
 *
 * @param askService - Service that retrieves evidence and answers.
 * @returns An Express router to mount at `/tenants`.
 */
export function createAskRouter(askService: AskService): Router {
  const router = Router();

  router.post('/:tenantId/ask', async (req, res) => {
    const tenantId = tenantIdSchema.safeParse(req.params.tenantId);
    if (!tenantId.success) {
      sendError(res, 400, 'invalid_tenant', 'Invalid tenant id', formatIssues(tenantId.error));
      return;
    }
    const body = askBodySchema.safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, 'invalid_request', 'Invalid request body', formatIssues(body.error));
      return;
    }
    res.status(200).json(await askService.ask(tenantId.data, body.data.question));
  });

  return router;
}
