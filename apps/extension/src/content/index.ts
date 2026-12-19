import {
  CONTENT_SOURCE,
  DAPP_RPC_CHANNEL,
  parseDappRpcResponse,
  parseInpageRequest,
} from '../bridge-messages.js';
import { getChromeApi } from '../chrome-types.js';
import { GRANTS_STORAGE_KEY, lostChains, parseGrants } from '../grants.js';
import { RPC_ERROR_CODES } from '../rpc-errors.js';

/**
 * Isolated-world MV3 content script.
 * Injects `inpage.js` into the page's MAIN world at `document_start` and
 * bridges framed `window.postMessage` RPC requests to the background worker.
 */
const chromeApi = getChromeApi();

function injectInpageProvider(): void {
  const container = document.head ?? document.documentElement;
  if (container === null) return;
  const script = document.createElement('script');
  script.src = chromeApi.runtime.getURL('inpage.js');
  script.async = false;
  script.onload = () => script.remove();
  container.insertBefore(script, container.firstChild);
}

injectInpageProvider();

function reply(message: Record<string, unknown>): void {
  window.postMessage({ source: CONTENT_SOURCE, ...message }, window.location.origin);
}

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  const request = parseInpageRequest(event.data);
  if (request === null) return;

  const { id, method, params } = request;
  void chromeApi.runtime
    .sendMessage({ channel: DAPP_RPC_CHANNEL, method, params })
    .then((raw) => {
      const response = parseDappRpcResponse(raw);
      if (response === null) {
        reply({
          id,
          ok: false,
          error: 'Stackr Wallet did not answer. Try again.',
          code: RPC_ERROR_CODES.disconnected,
        });
        return;
      }
      if (response.ok) {
        reply({ id, ok: true, result: response.result });
      } else {
        reply({ id, ok: false, error: response.error, code: response.code });
      }
    })
    .catch((err: unknown) => {
      // The worker stopped or the extension reloaded before it answered.
      reply({
        id,
        ok: false,
        error: err instanceof Error ? err.message : 'Extension bridge error',
        code: RPC_ERROR_CODES.disconnected,
      });
    });
});

// Tell the page when this site loses a chain grant, so its provider can emit
// `accountsChanged` / `disconnect` instead of still looking connected.
chromeApi.storage.onChanged?.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  const change = changes[GRANTS_STORAGE_KEY];
  if (change === undefined) return;
  const origin = window.location.origin;
  const before = parseGrants(change.oldValue)[origin] ?? [];
  const after = parseGrants(change.newValue)[origin] ?? [];
  const lost = lostChains(before, after);
  if (lost.length === 0) return;
  window.postMessage(
    { source: CONTENT_SOURCE, event: 'grantsRemoved', chains: lost },
    window.location.origin
  );
});
