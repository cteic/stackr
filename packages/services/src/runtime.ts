export interface RuntimeEnvironment {
  hasWindow?: boolean;
  hasDocument?: boolean;
  navigatorProduct?: string;
  locationProtocol?: string;
}

/**
 * True only in an HTTP(S) browser DOM environment where relative URLs (e.g.
 * `/api/*`) resolve against the web app's own origin.
 *
 * React Native defines `window` without a DOM `document`, and browser
 * extension popups run under `chrome-extension:` / `moz-extension:` /
 * `safari-web-extension:` where relative `/api/*` paths 404. Both must call
 * direct upstream URLs instead.
 */
export function isBrowserWithOrigin(
  env: RuntimeEnvironment = {
    hasWindow: typeof window !== 'undefined',
    hasDocument: typeof document !== 'undefined',
    navigatorProduct: typeof navigator !== 'undefined' ? navigator.product : undefined,
    locationProtocol: typeof location !== 'undefined' ? location.protocol : undefined,
  }
): boolean {
  if (!env.hasWindow || !env.hasDocument || env.navigatorProduct === 'ReactNative') {
    return false;
  }
  if (env.locationProtocol !== undefined) {
    return env.locationProtocol === 'http:' || env.locationProtocol === 'https:';
  }
  return true;
}
