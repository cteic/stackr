export interface RuntimeEnvironment {
  hasWindow?: boolean;
  hasDocument?: boolean;
  navigatorProduct?: string;
}

/**
 * True only in a browser DOM environment where relative URLs (e.g. `/api/*`)
 * resolve against a document origin.
 *
 * React Native defines `window` (and sets `navigator.product = 'ReactNative'`)
 * without a DOM `document`. Checking `typeof window !== 'undefined'` alone
 * misclassifies mobile as a browser and breaks `fetch('/api/...')` on device.
 */
export function isBrowserWithOrigin(
  env: RuntimeEnvironment = {
    hasWindow: typeof window !== 'undefined',
    hasDocument: typeof document !== 'undefined',
    navigatorProduct: typeof navigator !== 'undefined' ? navigator.product : undefined,
  }
): boolean {
  return (
    Boolean(env.hasWindow) && Boolean(env.hasDocument) && env.navigatorProduct !== 'ReactNative'
  );
}
