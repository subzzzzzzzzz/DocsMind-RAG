/**
 * One JSON error shape for every failure response:
 * `{ "error": { "code": "...", "message": "...", "details": [...] } }`
 */
import type { Response } from 'express';

/**
 * Sends a JSON error response.
 *
 * @param res - Express response.
 * @param status - HTTP status code.
 * @param code - Short machine-readable code (e.g. `invalid_request`).
 * @param message - Human-readable explanation.
 * @param details - Optional extra information (e.g. which fields were invalid).
 */
export function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown,
): void {
  res.status(status).json({ error: { code, message, ...(details ? { details } : {}) } });
}
