/**
 * Shared setup for the live tests. Each live suite is skipped unless the
 * credentials it needs are present in the environment.
 */
import { randomBytes } from 'node:crypto';
import { loadConfig } from '../src/config/env.ts';

/** Configuration read from the real environment (`.env` loaded by `npm run test:real`). */
export const config = loadConfig();

export const hasVoyage = Boolean(config.VOYAGE_API_KEY);
export const hasAnthropic = Boolean(config.ANTHROPIC_API_KEY);
export const hasAstra = Boolean(config.ASTRA_DB_API_ENDPOINT && config.ASTRA_DB_APPLICATION_TOKEN);

/** A throw-away collection name so live tests never touch real data. */
export function temporaryCollectionName(): string {
  return `docsmind_test_${randomBytes(4).toString('hex')}`;
}

/**
 * Retry settings for live Voyage calls. Accounts without a payment method are
 * limited to 3 requests per minute, so the live tests wait much longer between
 * retries than the production defaults do.
 */
export const patientVoyageOptions = { maxAttempts: 8, baseDelayMs: 8_000 } as const;
