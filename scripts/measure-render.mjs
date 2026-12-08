#!/usr/bin/env node
// Measures React render cost for every Storybook story tagged `perf`.
//
// Each story mounts a <PerfScenario> (src/perf/perf-scenario.tsx) that wraps
// the component in a React <Profiler> and drives a fixed number of updates.
// This script serves a built Storybook, opens each story in a fresh page
// `--runs` times after `--warmup` discarded runs, and reports the median.
//
// It follows the measure-script contract of the bundle-size workflow in
// cteic/foundry (docs/measurement.md): --build-dir, --json, --base,
// --markdown. It is a report, not a budget, so it exits 0 whenever it ran.
//
//   pnpm --filter @stackr/web build-storybook
//   node scripts/measure-render.mjs --build-dir apps/web/storybook-static
//
// Options: --runs (default 7), --warmup (default 1), --filter <story id part>.
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import { parseArgs } from 'node:util';

// Playwright is a dependency of apps/web, not of the workspace root.
const { chromium } = createRequire(new URL('../apps/web/package.json', import.meta.url))(
  '@playwright/test'
);

const { values: args } = parseArgs({
  options: {
    'build-dir': { type: 'string', default: 'apps/web/storybook-static' },
    json: { type: 'string' },
    base: { type: 'string' },
    markdown: { type: 'string' },
    runs: { type: 'string', default: '7' },
    warmup: { type: 'string', default: '1' },
    filter: { type: 'string' },
  },
});

const RUNS = Number(args.runs);
const WARMUP = Number(args.warmup);
const buildDir = resolve(args['build-dir']);

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

// Cross-origin isolation raises performance.now() precision in Chromium from
// 100 µs to 5 µs, which the sub-millisecond commits here need.
function serve(dir) {
  const server = createServer(async (req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = join(dir, path === '/' ? 'index.html' : path);
    if (!file.startsWith(dir)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(file);
      res.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-embedder-policy': 'require-corp',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function summarise(values) {
  const round = (v) => Math.round(v * 1000) / 1000;
  return {
    median: round(median(values)),
    min: round(Math.min(...values)),
    max: round(Math.max(...values)),
  };
}

function metricsOf(result) {
  const mount = result.commits.filter((c) => c.step === 0);
  const updates = result.commits.filter((c) => c.step > 0);
  const sum = (list) => list.reduce((total, c) => total + c.actualDuration, 0);
  return {
    mountMs: sum(mount),
    updateMs: sum(updates),
    updateCommits: updates.length,
  };
}

async function measureStory(browser, origin, story) {
  const samples = [];
  for (let run = 0; run < WARMUP + RUNS; run++) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${origin}/iframe.html?id=${story.id}&viewMode=story`);
    await page.waitForSelector('body[data-perf-done]', { timeout: 60_000 });
    const result = await page.evaluate(() => ({
      ...window.__perfResult,
      isolated: window.crossOriginIsolated,
    }));
    await page.close();
    if (!result.isolated) throw new Error('page is not cross-origin isolated');
    if (result.commits.length === 0) throw new Error(`${story.id}: Profiler recorded nothing`);
    if (run >= WARMUP)
      samples.push({ name: result.scenario, steps: result.steps, ...metricsOf(result) });
  }
  return {
    name: samples[0].name,
    steps: samples[0].steps,
    mountMs: summarise(samples.map((s) => s.mountMs)),
    updateMs: summarise(samples.map((s) => s.updateMs)),
    updateCommits: summarise(samples.map((s) => s.updateCommits)),
  };
}

function machine(browserVersion) {
  const cpus = os.cpus();
  return {
    cpu: cpus[0]?.model ?? 'unknown',
    cores: cpus.length,
    memoryGb: Math.round(os.totalmem() / 1024 ** 3),
    os: `${os.type()} ${os.release()} ${os.arch()}`,
    node: process.version,
    browser: `Chromium ${browserVersion} headless`,
    ci: Boolean(process.env.CI),
    // Other work on the machine inflates every number. Record it with them.
    loadAverage1m: Math.round(os.loadavg()[0] * 10) / 10,
  };
}

function change(now, before) {
  if (before === undefined) return 'new';
  if (before === 0) return now === 0 ? '0%' : 'n/a';
  const pct = ((now - before) / before) * 100;
  return `${pct > 0 ? '+' : ''}${pct.toFixed(0)}%`;
}

function toMarkdown(report, base) {
  const ms = (v) => v.toFixed(2);
  const lines = [
    '## Component render cost',
    '',
    `Median of ${report.runs} runs after ${report.warmup} warm-up, React profiling build, ${report.machine.cpu}, ${report.machine.browser}, load average ${report.machine.loadAverage1m}. A report, not a budget.`,
    '',
    '| Scenario | Mount ms | Updates ms (total) | Update commits |' +
      (base ? ' Updates vs base |' : ''),
    '| --- | ---: | ---: | ---: |' + (base ? ' ---: |' : ''),
  ];
  for (const [id, s] of Object.entries(report.scenarios)) {
    const before = base?.scenarios?.[id];
    const row = [
      s.name,
      ms(s.mountMs.median),
      `${ms(s.updateMs.median)} (${ms(s.updateMs.min)} to ${ms(s.updateMs.max)})`,
      String(s.updateCommits.median),
    ];
    if (base) row.push(change(s.updateMs.median, before?.updateMs.median));
    lines.push(`| ${row.join(' | ')} |`);
  }
  lines.push('');
  return lines.join('\n');
}

const index = JSON.parse(await readFile(join(buildDir, 'index.json'), 'utf8'));
const stories = Object.values(index.entries).filter(
  (entry) =>
    entry.type === 'story' &&
    entry.tags?.includes('perf') &&
    (!args.filter || entry.id.includes(args.filter))
);
if (stories.length === 0) throw new Error(`no stories tagged perf in ${buildDir}`);

const server = await serve(buildDir);
const origin = `http://127.0.0.1:${server.address().port}`;
// PERF_CHROMIUM_PATH runs a browser already on the machine when Playwright's
// own download is unavailable. The report names the browser either way.
const browser = await chromium.launch({ executablePath: process.env.PERF_CHROMIUM_PATH });

const report = {
  date: new Date().toISOString(),
  runs: RUNS,
  warmup: WARMUP,
  machine: machine(browser.version()),
  scenarios: {},
};
try {
  for (const story of stories) {
    report.scenarios[story.id] = await measureStory(browser, origin, story);
    const s = report.scenarios[story.id];
    console.log(
      `${s.name.padEnd(48)} mount ${s.mountMs.median.toFixed(2)} ms  updates ${s.updateMs.median.toFixed(2)} ms  commits ${s.updateCommits.median}`
    );
  }
} finally {
  await browser.close();
  server.close();
}

const base = args.base ? JSON.parse(await readFile(args.base, 'utf8')) : undefined;
if (args.json) await writeFile(args.json, `${JSON.stringify(report, null, 2)}\n`);
if (args.markdown) await writeFile(args.markdown, toMarkdown(report, base));
