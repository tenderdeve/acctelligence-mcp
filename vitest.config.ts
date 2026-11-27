import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['test/globalSetup.ts'],
    // Tests share one database, so test files run one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
    env: {
      LOG_LEVEL: 'silent',
    },
  },
});
