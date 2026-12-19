import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildManifest, DEV_MATCHES } from './manifest.mjs';

const manifest = JSON.parse(readFileSync(resolve(import.meta.dirname, '../manifest.json'), 'utf8'));

function allMatches(value) {
  return JSON.stringify(value).match(/"(?:https?):\/\/[^"]+"/g) ?? [];
}

describe('extension manifest', () => {
  it('runs on HTTPS pages only in the production manifest', () => {
    const prod = buildManifest(manifest, { dev: false });
    const hosts = allMatches(prod);
    expect(hosts.length).toBeGreaterThan(0);
    for (const host of hosts) expect(host).toBe('"https://*/*"');
  });

  it('adds the loopback hosts only to a development build', () => {
    const dev = buildManifest(manifest, { dev: true });
    for (const host of DEV_MATCHES) expect(allMatches(dev)).toContain(`"${host}"`);
  });

  it('needs a Chrome that can keep storage away from web pages, without the tabs permission', () => {
    expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(102);
    expect(manifest.permissions).not.toContain('tabs');
  });
});
