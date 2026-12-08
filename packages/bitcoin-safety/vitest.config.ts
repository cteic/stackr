import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Pure functions: no DOM and no platform globals.
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
