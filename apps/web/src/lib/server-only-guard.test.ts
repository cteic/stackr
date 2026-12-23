import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
const GUARD = /^import 'server-only';$/m;
/** Reads a Worker binding or secret, so the module can only be meant for the server. */
const READS_SERVER_ENV = /getCloudflareContext/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    const isSource = /\.tsx?$/.test(entry.name) && !/\.(test|d)\.tsx?$/.test(entry.name);
    return isSource ? [full] : [];
  });
}

/** Route handlers never reach the client bundle. Shared modules can be imported from anywhere. */
function isRouteHandler(file: string): boolean {
  return path.basename(file) === 'route.ts';
}

describe('server-only guard', () => {
  const shared = sourceFiles(SRC).filter(
    (file) => !isRouteHandler(file) && READS_SERVER_ENV.test(readFileSync(file, 'utf8'))
  );

  it('finds the shared modules that read server bindings', () => {
    const names = shared.map((file) => path.relative(SRC, file));
    expect(names).toContain(path.join('app', 'api', 'proxy-limit.ts'));
  });

  it.each(shared.map((file) => [path.relative(SRC, file), file]))(
    '%s imports server-only, so a client import fails the build',
    (_, file) => {
      expect(readFileSync(file, 'utf8')).toMatch(GUARD);
    }
  );
});
