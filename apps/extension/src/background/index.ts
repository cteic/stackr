import { getChromeApi } from '../chrome-types.js';
import { applySolanaRpcConfig } from '../solana-rpc-config.js';
import { createBackground } from './handler.js';

export type { PopupStateSnapshot } from '../messages.js';

applySolanaRpcConfig();
const chromeApi = getChromeApi();
const background = createBackground({ chromeApi });

// MV3 wakes a stopped worker for an event only if its listener was added
// while the script first ran, so every listener is registered here at once.
chromeApi.alarms.onAlarm.addListener((alarm) => background.handleAlarm(alarm));
chromeApi.runtime.onMessage.addListener((message, sender, sendResponse) =>
  background.handleMessage(message, sender, sendResponse)
);
