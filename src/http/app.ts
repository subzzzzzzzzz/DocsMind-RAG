/**
 * Express application factory.
 *
 * Building the app in a function (instead of a module-level singleton) lets
 * tests create isolated instances with their own fake services.
 */
import express, { type Express } from 'express';
import type { Logger } from 'pino';
import type { AskService } from '../services/askService.ts';
import type { BudgetService } from '../services/budgetService.ts';
import type { IngestService } from '../services/ingestService.ts';
import { createAskRouter } from './askRoute.ts';
import { createDocumentsRouter } from './documentsRoute.ts';
import { createErrorHandler, notFoundHandler } from './errorHandler.ts';
import { createRequestContext } from './requestContext.ts';
import { createTenantGate } from './tenantGate.ts';

/** Services the HTTP layer needs. */
export interface AppDependencies {
  readonly ingestService: IngestService;
  readonly askService: AskService;
  readonly budgetService: BudgetService;
  readonly logger: Logger;
}

/**
 * Creates the Express app with all routes registered.
 *
 * Middleware order matters: request context (ids, logging) first, then body
 * parsing, then the tenant gate (validation + rate limit) for tenant routes, and
 * finally the 404 and error handlers.
 *
 * @param deps - Services used by the routes.
 * @returns A configured Express application (not yet listening).
 */
export function createApp(deps: AppDependencies): Express {
  const app = express();

  app.use(createRequestContext(deps.logger));

  // Parse JSON request bodies. The size limit protects against huge uploads.
  app.use(express.json({ limit: '1mb' }));

  /** Liveness probe: returns 200 when the process is up. */
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/tenants/:tenantId', createTenantGate(deps.budgetService));
  app.use('/tenants', createDocumentsRouter(deps.ingestService));
  app.use('/tenants', createAskRouter(deps.askService));

  app.use(notFoundHandler);
  app.use(createErrorHandler(deps.logger));

  return app;
}
