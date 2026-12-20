import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { applySolanaRpcConfig } from '../solana-rpc-config.js';
import { App } from './App.js';

applySolanaRpcConfig();

const rootEl = document.getElementById('root');
if (rootEl !== null) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  );
}
