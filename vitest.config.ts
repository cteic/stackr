import { mergeConfig } from 'vitest/config';

import { createVitestConfig } from '@cteic/vitest-config';

// Root config holds global options (coverage) that apply across every
// project below. Run `pnpm test:coverage`.
export default mergeConfig(
  createVitestConfig({
    // Unit coverage targets the logic layer. Presentational components
    // (packages/ui), React components, and Next.js pages are covered by
    // Playwright E2E instead, so they are not counted here.
    coverageInclude: [
      'packages/analytics/src/**',
      'packages/models/src/**',
      'packages/services/src/**',
      'packages/charts/src/**',
      'apps/web/src/lib/**',
    ],
    // Thresholds act as a no-regression floor and are enforced in CI via the
    // "Coverage" step (`pnpm test:coverage`). Ratchet upward as the suite
    // grows; never let coverage drop.
    coverageFloor: { statements: 50, branches: 80, functions: 65, lines: 50 },
  }),
  {
    test: {
      // Glob discovery: a new app or package brings its own vitest.config.ts
      // and is picked up automatically, with no edit to a shared file.
      projects: [
        'apps/*/vitest.config.ts',
        'packages/*/vitest.config.ts',
        'scripts/vitest.config.ts',
      ],
      coverage: {
        exclude: ['**/test-setup.ts', '**/test-support/**', '**/bdd.ts', '**/index.ts'],
      },
    },
  }
);
