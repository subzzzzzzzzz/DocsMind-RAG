/**
 * Express application factory.
 *
 * Building the app in a function (instead of a module-level singleton) lets
 * tests create isolated instances with their own fake services.
 */
import express, { type Express } from 'express';
import type { AskService } from '../services/askService.ts';
import type { IngestService } from '../services/ingestService.ts';
import { createAskRouter } from './askRoute.ts';
import { createDocumentsRouter } from './documentsRoute.ts';

/** Services the HTTP layer needs. Grows as phases add features. */
export interface AppDependencies {
  readonly ingestService: IngestService;
  readonly askService: AskService;
}

/**
 * Creates the Express app with all routes registered.
 *
 * @param deps - Services used by the routes.
 * @returns A configured Express application (not yet listening).
 */
export function createApp(deps: AppDependencies): Express {
  const app = express();

  // Parse JSON request bodies. The size limit protects against huge uploads.
  app.use(express.json({ limit: '1mb' }));

  /** Liveness probe: returns 200 when the process is up. */
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.use('/tenants', createDocumentsRouter(deps.ingestService));
  app.use('/tenants', createAskRouter(deps.askService));

  return app;
}
