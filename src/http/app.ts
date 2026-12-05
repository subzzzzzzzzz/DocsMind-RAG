/**
 * Express application factory.
 *
 * Building the app in a function (instead of a module-level singleton) lets
 * tests create isolated instances and lets `server.ts` stay tiny.
 */
import express, { type Express } from 'express';

/**
 * Creates the Express app with all routes registered.
 *
 * @returns A configured Express application (not yet listening).
 */
export function createApp(): Express {
  const app = express();

  // Parse JSON request bodies. The size limit protects against huge uploads.
  app.use(express.json({ limit: '1mb' }));

  /** Liveness probe: returns 200 when the process is up. */
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
