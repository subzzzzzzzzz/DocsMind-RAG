/**
 * Request validation schemas (zod) shared by the routes.
 */
import { z } from 'zod';

/**
 * Tenant ids are limited to letters, digits, `_` and `-`. A strict format keeps
 * odd characters out of store queries and logs.
 */
export const tenantIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, 'tenant id must be 1-64 characters: letters, digits, _ or -');

/** Body of `POST /tenants/:tenantId/documents`. */
export const ingestBodySchema = z.object({
  source: z.string().trim().min(1, 'source is required').max(255),
  content: z.string().trim().min(1, 'content must not be empty'),
});

/** Body of `POST /tenants/:tenantId/ask`. */
export const askBodySchema = z.object({
  question: z.string().trim().min(1, 'question is required').max(1000),
});

/**
 * Converts zod issues into a compact, client-friendly list.
 *
 * @param error - A failed zod parse.
 * @returns `[{ path, message }]`.
 */
export function formatIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message }));
}
