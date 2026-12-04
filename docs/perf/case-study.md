# Case study: render cost of the /market components

Draft, 2026-12-04. Every number is a median of 7 runs after 1 warm-up, React profiling build, Apple M2 Max, Chromium 151 headless shell, React 19.3.1. Before and after were measured back to back in one session. Raw runs are in [runs/](runs/).

## Situation

The /market page in Stackr renders a live price chart, a 30-row order book and a depth chart, all fed by a live price and order-book stream. Nothing measured their render cost, so a slow change could land unseen.

## Task

Measure render cost per component under realistic updates, fix the worst offenders one at a time with a before and after number for each, and keep measuring on every pull request.

## Action

1. Added Storybook with stories that mount each component in a React `<Profiler>` and drive 60 live updates or pointer moves from seeded data.
2. Recorded a dated baseline with the machine and load next to the numbers: [component-baseline.md](component-baseline.md).
3. Moved PriceChart's static layers into a memoised component, so a pointer move re-renders only the crosshair.
4. Cached `Intl.NumberFormat` and `Intl.DateTimeFormat` instances, which were rebuilt on every formatted value.
5. Added a CI job that measures each pull request against its base in one job and posts the change as a comment.

Each fix has a regression test that fails on the old code. All five steps landed in [cteic/stackr#284](https://github.com/cteic/stackr/pull/284).

## Result

React render time for 60 updates, before and after both fixes:

| Scenario                                   | Before ms | After ms | Change |
| ------------------------------------------ | --------: | -------: | -----: |
| PriceChart: 60 pointer moves on 228 points |     50.39 |     4.55 |   -91% |
| PriceChart: 60 live ticks on 168 points    |     50.19 |    17.81 |   -65% |
| Orderbook: 60 book updates, 30 rows        |     39.91 |     7.52 |   -81% |
| Orderbook: pointer over each of 30 rows    |     20.45 |     4.32 |   -79% |
| DepthChart: 60 book updates (control)      |      5.45 |     5.19 |    -5% |

Per fix, each against the same base:

| Fix                    | Scenario                    | Before ms | After ms | Change |
| ---------------------- | --------------------------- | --------: | -------: | -----: |
| PriceChart hover layer | 60 pointer moves            |     51.36 |    10.90 |   -79% |
| Cached Intl formatters | Orderbook hover, 30 rows    |     20.18 |     4.56 |   -77% |
| Cached Intl formatters | PriceChart 60 pointer moves |     50.84 |     9.52 |   -81% |

DepthChart formats nothing and neither fix touched it, so its movement shows the noise: within 6% in every comparison. The machine's load average ran between 48 and 141 during these runs, on `dev` at `65f3d35`.
