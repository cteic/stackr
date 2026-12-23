import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { buildManifest, DEV_MATCHES, esbuildTarget } from './manifest.mjs';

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

  it('asks only for the permissions the code uses', () => {
    expect([...manifest.permissions].sort()).toEqual(['alarms', 'storage']);
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('optional_permissions');
  });

  it.each([false, true])('exposes no web-accessible file to sites (dev build: %s)', (dev) => {
    expect(buildManifest(manifest, { dev })).not.toHaveProperty('web_accessible_resources');
  });

  it('runs the provider in the page world before page scripts, and the bridge isolated', () => {
    expect(Number(manifest.minimum_chrome_version)).toBeGreaterThanOrEqual(111);
    const inpage = manifest.content_scripts.find((entry) => entry.js.includes('inpage.js'));
    const bridge = manifest.content_scripts.find((entry) => entry.js.includes('content.js'));
    expect(inpage).toMatchObject({ world: 'MAIN', run_at: 'document_start' });
    expect(inpage.js).toEqual(['inpage.js']);
    expect(bridge).toMatchObject({ run_at: 'document_start' });
    expect(bridge).not.toHaveProperty('world');
    expect(bridge.matches).toEqual(inpage.matches);
  });

  it('builds for the oldest Chrome the manifest accepts', () => {
    expect(esbuildTarget(manifest)).toBe(`chrome${manifest.minimum_chrome_version}`);
  });
});
