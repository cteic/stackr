/** Hosts a development build also runs on, for local dapps and the E2E check. */
export const DEV_MATCHES = ['http://localhost/*', 'http://127.0.0.1/*'];

/**
 * The checked-in manifest is the production one: HTTPS pages only. A dev
 * build adds the loopback hosts to the content script and the inpage script.
 */
export function buildManifest(manifest, { dev }) {
  const withDev = (matches) => (dev ? [...new Set([...matches, ...DEV_MATCHES])] : matches);
  return {
    ...manifest,
    content_scripts: manifest.content_scripts.map((entry) => ({
      ...entry,
      matches: withDev(entry.matches),
    })),
    web_accessible_resources: manifest.web_accessible_resources.map((entry) => ({
      ...entry,
      matches: withDev(entry.matches),
    })),
  };
}
