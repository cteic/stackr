import { getChromeApi } from '../chrome-types.js';

/**
 * Isolated-world MV3 content script.
 * Injects `inpage.js` into the page's MAIN world at `document_start` and
 * bridges framed `window.postMessage` RPC requests to the background worker.
 */
const chromeApi = getChromeApi();

const REQUEST_SOURCE = 'stackr-inpage';
const RESPONSE_SOURCE = 'stackr-content';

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

window.addEventListener('message', (event: MessageEvent) => {
  if (event.source !== window) return;
  const data = event.data as Record<string, unknown> | null;
  if (
    data === null ||
    typeof data !== 'object' ||
    data.source !== REQUEST_SOURCE ||
    typeof data.id !== 'string' ||
    typeof data.method !== 'string'
  ) {
    return;
  }

  const requestId = data.id;
  void chromeApi.runtime
    .sendMessage<{ ok: boolean; result?: unknown; error?: string }>({
      channel: 'stackr:dapp-rpc',
      method: data.method,
      params: data.params,
    })
    .then((response) => {
      window.postMessage(
        {
          source: RESPONSE_SOURCE,
          id: requestId,
          ok: response?.ok === true,
          result: response?.result,
          error: response?.error,
        },
        window.location.origin
      );
    })
    .catch((err: unknown) => {
      window.postMessage(
        {
          source: RESPONSE_SOURCE,
          id: requestId,
          ok: false,
          error: err instanceof Error ? err.message : 'Extension bridge error',
        },
        window.location.origin
      );
    });
});
