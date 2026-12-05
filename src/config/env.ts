/**
 * Environment configuration.
 *
 * All settings come from environment variables and are validated once at
 * startup. If something is wrong the process fails immediately with a clear
 * message instead of misbehaving later ("fail fast").
 */
import { z } from 'zod';

/** Treats an empty string (e.g. `KEY=` in a .env file) as "not set". */
const optionalString = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().min(1).optional(),
);

const envSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    STORE: z.enum(['memory', 'astra']).default('memory'),
    CHUNK_MAX_CHARS: z.coerce.number().int().min(100).default(1000),
    CHUNK_OVERLAP_CHARS: z.coerce.number().int().min(0).default(200),
    MIN_VECTOR_SCORE: z.coerce.number().min(0).max(1).default(0.3),
    REQUESTS_PER_MINUTE: z.coerce.number().int().min(1).default(60),
    DAILY_TOKEN_BUDGET: z.coerce.number().int().min(1).default(200000),
    ASTRA_DB_API_ENDPOINT: optionalString,
    ASTRA_DB_APPLICATION_TOKEN: optionalString,
    VOYAGE_API_KEY: optionalString,
    ANTHROPIC_API_KEY: optionalString,
  })
  .refine((env) => env.CHUNK_OVERLAP_CHARS < env.CHUNK_MAX_CHARS, {
    message: 'CHUNK_OVERLAP_CHARS must be smaller than CHUNK_MAX_CHARS',
    path: ['CHUNK_OVERLAP_CHARS'],
  })
  .refine(
    (env) => env.STORE !== 'astra' || (env.ASTRA_DB_API_ENDPOINT && env.ASTRA_DB_APPLICATION_TOKEN),
    {
      message: 'STORE=astra requires ASTRA_DB_API_ENDPOINT and ASTRA_DB_APPLICATION_TOKEN',
      path: ['STORE'],
    },
  );

/** Validated, typed application configuration. */
export type Config = z.infer<typeof envSchema>;

/**
 * Parses and validates environment variables.
 *
 * @param env - Raw variables; defaults to `process.env`. Injectable so tests
 *   can pass their own values without touching the real environment.
 * @returns The validated configuration.
 * @throws Error listing every invalid variable.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  return result.data;
}
