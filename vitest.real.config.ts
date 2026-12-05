import { defineConfig } from 'vitest/config';

/**
 * Configuration for the LIVE tests in `test-real/`. They call the real Voyage,
 * Astra and Anthropic services, so they are excluded from `npm test` and run
 * only with `npm run test:real` (which loads `.env`).
 */
export default defineConfig({
  test: {
    include: ['test-real/**/*.test.ts'],
    environment: 'node',
    testTimeout: 600_000,
    hookTimeout: 600_000,
    // One file at a time: they share rate-limited accounts.
    fileParallelism: false,
  },
});
