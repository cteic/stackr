# Stackr Wallet Extension (`@stackr/extension`)

Manifest V3 browser extension for Chrome, Brave, and Chromium browsers. Shares `@stackr/signer`, `@stackr/models`, and `@stackr/services` with the Stackr web and mobile apps.

## Features

- **Unified self-custody vault:** One BIP-39 recovery phrase encrypted with PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM in `chrome.storage.local`, unlocked into `chrome.storage.session` (trusted extension contexts only) with a 15-minute idle auto-lock that only user actions reset. Local storage is restricted to the extension's own contexts.
- **Multi-chain accounts:** Bitcoin (Taproot P2TR), Stacks (Leather BIP-44), Ethereum (EIP-1193/EIP-6963), Solana, and Sui, with one-click copy and Receive QR codes.
- **Browser-verified origin approvals:** Chrome supplies `sender.origin` directly on every dapp connection and signing request. Grants are per site and per chain, survive the worker stopping, and can be revoked from the Requests tab.
- **Sends with the fee you approved:** BTC, STX, ETH, SOL and SUI sends show the fee and total debit before Confirm and sign exactly that quote. An uncertain broadcast offers Check again, which re-sends the same signed transaction and never treats a refusal as not sent.
- **Provider standards:**
  - Bitcoin: WBIP-004 (`window.stackr.btc`, `window.btc` fallback)
  - Stacks: SIP-030 (`window.stackr.stacks`, `window.StacksProvider` fallback)
  - Ethereum and Hyperliquid: EIP-1193 + EIP-6963 (`window.stackr.ethereum`, `eth_signTypedData_v4`)

## Build and load unpacked

```bash
pnpm --filter @stackr/extension build
```

1. Open `chrome://extensions` (or `brave://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `apps/extension/dist`.

`dist/` is the release build: its manifest runs on HTTPS pages only. For a dapp on `http://localhost` or `http://127.0.0.1`, build `dist-dev/` instead and load that:

```bash
pnpm --filter @stackr/extension build:dev
```

## Browser check (manual)

`pnpm --filter @stackr/extension test:e2e` builds `dist-dev/`, loads it into Playwright's Chromium in headless mode and runs vault setup, lock and unlock, provider injection, and the connect, reject and locked-account checks against a local page. Install the browser once with `pnpm --filter @stackr/web exec playwright install chromium`. Set `STACKR_E2E_CHROMIUM` to use another Chromium binary, or `STACKR_E2E_HEADED=1` to watch it run. It is not in CI yet: it has only been run on macOS.
