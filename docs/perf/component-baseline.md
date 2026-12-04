# Component render baseline

Recorded 2026-12-04 on `dev` at `65f3d35`. Machine-readable copy: [component-baseline.json](component-baseline.json).

The /market page renders the heaviest client components in the web app: the price chart, the order book and the depth chart. Each one is measured here by a Storybook story that mounts it inside a React `<Profiler>`, then drives the same updates the page receives in use.

## Results

Median of 7 runs after 1 discarded warm-up run. Every run is a fresh page.

| Scenario                                   | Mount ms | Updates ms, total (min to max) | Update commits |
| ------------------------------------------ | -------: | -----------------------------: | -------------: |
| PriceChart: 60 pointer moves on 228 points |    12.53 |         50.39 (49.38 to 51.07) |             60 |
| PriceChart: 60 live ticks on 168 points    |    12.27 |         50.19 (49.15 to 52.35) |             60 |
| Orderbook: 60 book updates, 30 rows        |    10.79 |         39.91 (39.42 to 40.18) |             60 |
| Orderbook: pointer over each of 30 rows    |    10.74 |         20.45 (19.64 to 21.05) |             30 |
| DepthChart: 60 book updates, 25 levels     |     1.88 |            5.45 (5.35 to 5.53) |             60 |

"Mount" is every commit before the first update, so it includes the re-render after the chart measures its container width. "Updates" sums React's `actualDuration` over the update commits: the time React spent rendering the component tree. It excludes layout and paint.

## Machine

| Item         | Value                                                                     |
| ------------ | ------------------------------------------------------------------------- |
| CPU          | Apple M2 Max, 12 cores, 96 GB                                             |
| OS           | macOS 26.6.1 (Darwin 25.6.0, arm64)                                       |
| Runtime      | Node v24.16.0                                                             |
| Browser      | Chromium 151.0.7922.34 headless shell, viewport 1280 by 900               |
| React        | 19.3.1 profiling build, React Compiler on for `apps/web/src`              |
| Load average | 47.9 when the run started. Other work shared the machine, see Noise below |

## What the numbers say

1. **PriceChart hover costs as much as a data update.** A pointer move changes only the crosshair, yet it costs 0.84 ms, the same as a new tick. Every move re-renders the grid, both axes and their tick labels.
2. **The order book re-renders all 30 rows on hover.** Hovering one row costs 0.68 ms, about the same as a full book update at 0.67 ms.
3. **The depth chart is cheap.** 0.09 ms per book update. It is not worth fixing first.

These describe where time goes. The causes below are read from the source and are unverified until a fix is measured.

| Cause                                                                         | Where                                                   |
| ----------------------------------------------------------------------------- | ------------------------------------------------------- |
| Hover state lives in `PriceChart`, so the static layers re-render with it     | `packages/charts/src/react/price-chart.tsx`             |
| `formatFiat` and `formatCrypto` build a new `Intl.NumberFormat` per call      | `packages/services/src/format.ts`                       |
| `formatAxisTime` calls `toLocaleDateString` with options per tick             | `apps/web/src/lib/chart-assets.ts`                      |
| `computeAxisTicks` runs twice per axis per render: in the chart and in `Axis` | `packages/charts/src/react/price-chart.tsx`, `axis.tsx` |

## Noise

Other work shared the machine: the 1-minute load average ran between 48 and 141 across these runs, against 12 cores. Three runs of this base in one session put the PriceChart hover median between 50.39 and 51.36 ms. One of them put the Orderbook update median at 47.13 ms against about 40 ms in the other two, with runs from 38.59 to 50.91 ms. Treat a change under 15% as noise on this machine. Compare a fix against its base on the same machine in the same session, never against this file alone.

## Method

- Stories live in `apps/web/src/perf/`, tagged `perf`. Data comes from seeded fixtures in `apps/web/src/perf/fixtures.ts`, so every run renders the same input.
- `PerfScenario` (`apps/web/src/perf/perf-scenario.tsx`) mounts the component, waits two frames, then applies one update per step and waits two frames again. Prop updates re-render with new data. Pointer scenarios dispatch DOM events at the rendered element.
- Storybook builds with `react-dom/profiling` in place of `react-dom/client`, because React only calls `onRender` in development or in the profiling build. The React Compiler runs over `apps/web/src` only, matching `reactCompiler: true` in `next.config.ts`. Workspace packages such as `@stackr/charts` ship as `tsc` output and stay uncompiled, as in production.
- `scripts/measure-render.mjs` serves the build with cross-origin isolation headers, which gives `performance.now()` 5 µs precision in place of 100 µs.

## Re-run

```bash
pnpm turbo run build --filter=@stackr/web^...
pnpm --filter @stackr/web build-storybook
pnpm --filter @stackr/web exec playwright install --with-deps chromium
node scripts/measure-render.mjs --json docs/perf/component-baseline.json --markdown report.md
```

Add `--base <old.json>` to print the change against an earlier run. Set `PERF_CHROMIUM_PATH` to use a Chromium already on the machine when Playwright's browser download is unavailable.
