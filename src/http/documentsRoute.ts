/**
 * Route: document ingestion.
 *
 * POST /tenants/:tenantId/documents  { "source": "guide.md", "content": "# ..." }
 */
import { Router } from 'express';
import type { IngestService } from '../services/ingestService.ts';
import { sendError } from './errors.ts';
import { formatIssues, ingestBodySchema, tenantIdSchema } from './validation.ts';

/**
 * Creates the documents router.
 *
 * @param ingestService - Service that chunks, embeds and stores documents.
 * @returns An Express router to mount at `/tenants`.
 */
export function createDocumentsRouter(ingestService: IngestService): Router {
  const router = Router();

  router.post('/:tenantId/documents', async (req, res) => {
    const tenantId = tenantIdSchema.safeParse(req.params.tenantId);
    if (!tenantId.success) {
      sendError(res, 400, 'invalid_tenant', 'Invalid tenant id', formatIssues(tenantId.error));
      return;
    }
    const body = ingestBodySchema.safeParse(req.body);
    if (!body.success) {
      sendError(res, 400, 'invalid_request', 'Invalid request body', formatIssues(body.error));
      return;
    }
    const result = await ingestService.ingestDocument(
      tenantId.data,
      body.data.source,
      body.data.content,
    );
    res.status(200).json(result);
  });

  return router;
}
