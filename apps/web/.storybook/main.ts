import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';
import react from '@vitejs/plugin-react';

const src = fileURLToPath(new URL('../src', import.meta.url));

const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  core: { disableTelemetry: true },
  viteFinal(viteConfig) {
    // Storybook adds its own React plugin. Swap it for one that runs the React
    // Compiler over apps/web only, the same files `reactCompiler: true` compiles
    // in next.config.ts. Workspace packages such as @stackr/charts ship as
    // tsc output and are not compiled in production, so they stay uncompiled.
    const plugins = (viteConfig.plugins ?? []).flat().filter((plugin) => {
      const name = plugin && typeof plugin === 'object' && 'name' in plugin ? plugin.name : '';
      return !String(name).startsWith('vite:react-');
    });
    plugins.push(
      react({
        include: /apps\/web\/src\/.*\.tsx?$/,
        babel: { plugins: [['babel-plugin-react-compiler', {}]] },
      })
    );
    return {
      ...viteConfig,
      plugins,
      resolve: {
        ...viteConfig.resolve,
        alias: [
          { find: /^@\//, replacement: `${src}/` },
          // React only calls <Profiler onRender> in development or in the
          // profiling build. Measure the production build with profiling on.
          { find: /^react-dom\/client$/, replacement: 'react-dom/profiling' },
        ],
      },
    };
  },
};

export default config;
