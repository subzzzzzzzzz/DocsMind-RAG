/**
 * Central error handling: every failure becomes the same JSON error shape, and
 * clients never see stack traces or internal error messages.
 */
import type { ErrorRequestHandler, RequestHandler } from 'express';
import type { Logger } from 'pino';
import { BudgetExceededError } from '../services/budgetService.ts';
import { sendError } from './errors.ts';

/** Shape of errors raised by Express body parsing (the `http-errors` package). */
interface HttpError extends Error {
  status: number;
  type?: string;
}

/** True for errors that carry an HTTP 4xx status, such as bad JSON or a too-large body. */
function isClientHttpError(error: unknown): error is HttpError {
  return (
    error instanceof Error &&
    typeof (error as Partial<HttpError>).status === 'number' &&
    (error as HttpError).status >= 400 &&
    (error as HttpError).status < 500
  );
}

/** Responds 404 in the standard JSON shape for unknown routes. */
export const notFoundHandler: RequestHandler = (_req, res) => {
  sendError(res, 404, 'not_found', 'Route not found');
};

/**
 * Creates the error-handling middleware (mount it last).
 *
 * @param logger - Application logger; unexpected errors are logged here.
 * @returns Express error middleware.
 */
export function createErrorHandler(logger: Logger): ErrorRequestHandler {
  // Express identifies error middleware by its four parameters; `_next` must stay.
  return (error, _req, res, _next) => {
    if (error instanceof BudgetExceededError) {
      res.setHeader('Retry-After', String(error.retryAfterSeconds));
      sendError(
        res,
        429,
        error.kind === 'requests' ? 'rate_limited' : 'token_budget_exceeded',
        error.message,
        { retryAfterSeconds: error.retryAfterSeconds },
      );
      return;
    }
    if (isClientHttpError(error)) {
      if (error.status === 413) {
        sendError(res, 413, 'payload_too_large', 'Request body is too large');
      } else if (error.type === 'entity.parse.failed') {
        sendError(res, 400, 'invalid_json', 'Request body is not valid JSON');
      } else {
        sendError(res, error.status, 'bad_request', 'Bad request');
      }
      return;
    }
    // Unexpected failure: log the details server-side, tell the client nothing internal.
    logger.error({ requestId: res.locals.requestId, err: error }, 'unhandled error');
    sendError(res, 500, 'internal_error', 'Internal server error');
  };
}
