import { useSyncExternalStore } from 'react';

import { createLinkKeyReset } from './link-key-reset';
import { disconnectLink, getLinkSignBridge } from './link-singleton';
import { onLocalKeysChanging } from './local-wallet-singleton';
import { createSignRequestQueue, type SignRequestQueueState } from './sign-requests';

/**
 * One queue for the app, fed by the Stackr Link bridge: requests relayed from
 * a paired portfolio land here, and the sheet's approve/reject flows back
 * through the same bridge to the encrypted channel.
 */
const queue = createSignRequestQueue(getLinkSignBridge().transport);

onLocalKeysChanging(
  createLinkKeyReset({
    clearQueue: () => queue.getState().clear(),
    disconnect: disconnectLink,
  })
);

export function useSignQueue(): SignRequestQueueState {
  return useSyncExternalStore(queue.subscribe, queue.getState, queue.getState);
}
