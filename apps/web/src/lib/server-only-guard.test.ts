import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
const GUARD = /^import 'server-only';$/m;
/** Reads a Worker binding or secret, so the module can only be meant for the server. */
const READS_SERVER_ENV = /getCloudflareContext/;

/** Source with comments removed, so a commented-out import or call counts for nothing. */
function withoutComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');
}

function readCode(file: string): string {
  return withoutComments(readFileSync(file, 'utf8'));
}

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
    (file) => !isRouteHandler(file) && READS_SERVER_ENV.test(readCode(file))
  );

  it('finds the shared modules that read server bindings', () => {
    const names = shared.map((file) => path.relative(SRC, file));
    expect(names).toContain(path.join('app', 'api', 'proxy-limit.ts'));
  });

  it.each(shared.map((file) => [path.relative(SRC, file), file]))(
    '%s imports server-only, so a client import fails the build',
    (_, file) => {
      expect(readCode(file)).toMatch(GUARD);
    }
  );

  it('does not count an import inside a comment as the guard', () => {
    const blockComment = "/*\nimport 'server-only';\n*/\nexport const value = 1;\n";
    const lineComment = "// import 'server-only';\nexport const value = 1;\n";
    expect(withoutComments(blockComment)).not.toMatch(GUARD);
    expect(withoutComments(lineComment)).not.toMatch(GUARD);
    expect(withoutComments("import 'server-only';\nexport const value = 1;\n")).toMatch(GUARD);
  });
});
