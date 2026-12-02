import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { createCollectorServer, openLngetReader } from './server.js';

async function run(): Promise<void> {
  const { values } = parseArgs({
    options: {
      db: { type: 'string' },
      network: { type: 'string' },
      port: { type: 'string', default: '18760' },
    },
  });
  if (
    !values.db ||
    (values.network !== 'regtest' && values.network !== 'signet') ||
    !values.port ||
    !/^[1-9][0-9]{3,4}$/.test(values.port) ||
    Number(values.port) < 1024 ||
    Number(values.port) > 65535
  )
    throw new Error('Use --db /absolute/path/events.db --network regtest|signet [--port 18760].');
  const probe = createServer();
  await new Promise<void>((complete, fail) => {
    probe.once('error', fail);
    probe.listen(Number(values.port), '127.0.0.1', complete);
  });
  await new Promise<void>((complete, fail) =>
    probe.close(error => (error ? fail(error) : complete())),
  );
  const reader = openLngetReader(resolve(values.db), values.network);
  const token = randomBytes(32).toString('hex');
  const collector = createCollectorServer(reader, token);
  await new Promise<void>((complete, fail) => {
    collector.once('error', fail);
    collector.listen(0, '127.0.0.1', complete);
  });
  const address = collector.address();
  if (!address || typeof address === 'string') throw new Error('Local collector did not start.');
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const web = resolve(root, 'apps/web');
  const child = spawn(
    process.execPath,
    [
      resolve(web, 'node_modules/next/dist/bin/next'),
      'dev',
      '--hostname',
      '127.0.0.1',
      '--port',
      values.port,
    ],
    {
      cwd: web,
      stdio: 'inherit',
      env: {
        ...process.env,
        STACKR_LNGET_ENABLED: '1',
        STACKR_LNGET_VIEWER_ORIGIN: 'http://127.0.0.1:' + values.port,
        STACKR_LNGET_COLLECTOR_URL: 'http://127.0.0.1:' + address.port,
        STACKR_LNGET_COLLECTOR_TOKEN: token,
      },
    },
  );
  let closing = false;
  function shutdown(code = 0): void {
    if (closing) return;
    closing = true;
    child.kill('SIGTERM');
    collector.close(() => {
      reader.close();
      process.exitCode = code;
    });
  }
  child.once('error', () => {
    console.error('Could not start the local viewer.');
    shutdown(1);
  });
  child.once('exit', code => shutdown(code ?? 1));
  process.once('SIGINT', () => shutdown());
  process.once('SIGTERM', () => shutdown());
  console.log(
    'Open http://127.0.0.1:' + values.port + '/labs/payments and choose Connect local lnget.',
  );
  console.log('Only test-payment records are read. This command cannot make payments.');
}

run().catch(() => {
  console.error(
    'Could not start tracking. Use Node 22.13+, an existing lnget events database, --network regtest or signet, and a free local port.',
  );
  process.exitCode = 1;
});
