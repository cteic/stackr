import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Use the React 17+ automatic JSX runtime so component tests don't need a
  // `React` import in scope (matches Next.js's transform).
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test-setup.ts'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      // `server-only` throws when loaded outside a server build. Tests run the
      // server modules directly, so they get an empty module in its place.
      'server-only': path.resolve(__dirname, 'src/test-stubs/server-only.ts'),
    },
  },
});
