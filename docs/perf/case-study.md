# Case study: render cost of the /market components

Draft, 2026-12-03. Every number is a median of 7 runs after 1 warm-up, React profiling build, Apple M2 Max, Chromium 151 headless shell, React 19.3.1. Before and after were measured back to back in one session. Raw runs are in [runs/](runs/).

## Situation

The /market page in Stackr renders a live price chart, a 30-row order book and a depth chart, all fed by a live price and order-book stream. Nothing measured their render cost, so a slow change could land unseen.

## Task

Measure render cost per component under realistic updates, fix the worst offenders one at a time with a before and after number for each, and keep measuring on every pull request.

## Action

1. Added Storybook with stories that mount each component in a React `<Profiler>` and drive 60 live updates or pointer moves from seeded data. [cteic/stackr#275](https://github.com/cteic/stackr/pull/275).
2. Recorded a dated baseline with the machine and load next to the numbers. [cteic/stackr#277](https://github.com/cteic/stackr/pull/277), [component-baseline.md](component-baseline.md).
3. Moved PriceChart's static layers into a memoised component, so a pointer move re-renders only the crosshair. [cteic/stackr#278](https://github.com/cteic/stackr/pull/278).
4. Cached `Intl.NumberFormat` and `Intl.DateTimeFormat` instances, which were rebuilt on every formatted value. [cteic/stackr#279](https://github.com/cteic/stackr/pull/279).
5. Added a CI job that measures each pull request against its base in one job and posts the change as a comment. [cteic/stackr#280](https://github.com/cteic/stackr/pull/280).

Each fix has a regression test that fails on the old code.

## Result

React render time for 60 updates, before and after both fixes:

| Scenario                                   | Before ms | After ms | Change |
| ------------------------------------------ | --------: | -------: | -----: |
| PriceChart: 60 pointer moves on 228 points |     51.94 |     5.26 |   -90% |
| PriceChart: 60 live ticks on 168 points    |     51.47 |    16.69 |   -68% |
| Orderbook: 60 book updates, 30 rows        |     38.72 |     7.44 |   -81% |
| Orderbook: pointer over each of 30 rows    |     20.23 |     4.63 |   -77% |
| DepthChart: 60 book updates (control)      |      4.72 |     5.20 |   +10% |

Per fix, each against the same base:

| Fix                                                                | Scenario                    | Before ms | After ms | Change |
| ------------------------------------------------------------------ | --------------------------- | --------: | -------: | -----: |
| [PriceChart hover layer](https://github.com/cteic/stackr/pull/278) | 60 pointer moves            |     46.87 |    12.08 |   -74% |
| [Cached Intl formatters](https://github.com/cteic/stackr/pull/279) | Orderbook 60 book updates   |     37.06 |     6.96 |   -81% |
| [Cached Intl formatters](https://github.com/cteic/stackr/pull/279) | PriceChart 60 pointer moves |     46.59 |     8.30 |   -82% |

DepthChart formats nothing and neither fix touched it, so its movement shows the noise: within 12% in every comparison. The machine's load average ran between 36 and 213 during these runs, on `dev` at `6e0ff88` with React 19.3.1.
