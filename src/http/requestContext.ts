/**
 * Request id and access logging.
 *
 * Every request gets an id (taken from a safe incoming `X-Request-Id`, otherwise
 * generated), returned in the response header and attached to every log line, so
 * one request can be traced across logs.
 *
 * LOGGING RULE: only metadata is logged (method, path without query string,
 * status, duration, ids). Request bodies, headers and document text are never logged.
 */
import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Logger } from 'pino';

/** An incoming request id is accepted only if it is short and made of safe characters. */
const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Creates the request-context middleware.
 *
 * @param logger - Application logger.
 * @returns Express middleware; mount it first.
 */
export function createRequestContext(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const incoming = req.header('x-request-id');
    const requestId = incoming && SAFE_REQUEST_ID.test(incoming) ? incoming : randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('X-Request-Id', requestId);

    const startedAt = process.hrtime.bigint();
    res.on('finish', () => {
      logger.info(
        {
          requestId,
          // Set by the tenant gate only after the id passed validation.
          tenantId: res.locals.tenantId,
          method: req.method,
          path: req.originalUrl.split('?')[0],
          status: res.statusCode,
          durationMs: Number(process.hrtime.bigint() - startedAt) / 1e6,
        },
        'request completed',
      );
    });
    next();
  };
}
