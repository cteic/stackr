import { openBrowserModule, type BrowserLoadOptions } from './browser.ts';
import { createDecoder, type Decoder } from './decoder.ts';

export * from './shared.ts';
export { openBrowserModule, type BrowserLoadOptions } from './browser.ts';

export function createBtcHrt(options: BrowserLoadOptions = {}): Decoder {
  return createDecoder(() => openBrowserModule(options));
}

const page = createBtcHrt();

export const explain: Decoder['explain'] = (input, options) => page.explain(input, options);

export const load: Decoder['load'] = () => page.load();

export const close: Decoder['close'] = () => page.close();
