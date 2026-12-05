import { defineConfig } from 'vitest/config';

/** Vitest configuration: unit and HTTP tests live in `test/`. */
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
