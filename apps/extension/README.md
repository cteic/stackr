# Stackr Wallet Extension (`@stackr/extension`)

Manifest V3 browser extension for Chrome, Brave, and Chromium browsers. Shares `@stackr/signer`, `@stackr/models`, and `@stackr/services` with the Stackr web and mobile apps.

## Features

- **Unified self-custody vault:** One BIP-39 recovery phrase encrypted with PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM in `chrome.storage.local`, unlocked into `chrome.storage.session` (trusted extension contexts only) with a 15-minute idle auto-lock that only user actions reset. Local storage is restricted to the extension's own contexts.
- **Multi-chain accounts:** Bitcoin (Taproot P2TR), Stacks (Leather BIP-44), Ethereum (EIP-1193/EIP-6963), Solana, and Sui, with one-click copy and Receive QR codes.
- **Browser-verified origin approvals:** Chrome supplies `sender.origin` directly on every dapp connection and signing request. Grants are per site and per chain, survive the worker stopping, and can be revoked from the Requests tab.
- **Sends with the fee you approved:** BTC, STX, ETH, SOL and SUI sends show the fee and total debit before Confirm and sign exactly that quote. An uncertain broadcast offers Check again, which re-sends the same signed transaction and never treats a refusal as not sent.
- **Prompts that show what is signed:** A typed-data prompt (`eth_signTypedData_v4`) lists only the fields named in `types[primaryType]`, names the network from the chain id, and warns about permits, Permit2 approvals and unlimited amounts. A key the signature does not cover is dropped before the prompt and before the signer. A PSBT prompt checks the wallet's own inputs for inscriptions and runes first: it warns when a coin carries one and refuses when the indexer fails. No indexer ships configured today, so the prompt says the coins could not be checked and flags any coin of 10,000 sats or less.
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

### Solana RPC endpoint

Solana balances and sends use the public mainnet RPC, which rate-limits. A refused request shows "network busy, try again" rather than a generic failure. To use another endpoint, set `STACKR_SOLANA_RPC_URL` when building:

```bash
STACKR_SOLANA_RPC_URL=https://rpc.example.org pnpm --filter @stackr/extension build
```

This setting is for keyless endpoints only. The URL is inlined into the public bundle, so it must be a bare `https` origin with no path, query, fragment or credentials: providers put keys in any of those. Any other value fails the build with the reason. A keyed endpoint needs a server-side proxy.

## Browser check (manual)

`pnpm --filter @stackr/extension test:e2e` builds `dist-dev/`, loads it into Playwright's Chromium in headless mode and runs vault setup, lock and unlock, provider injection, and the connect, reject and locked-account checks against a local page. Install the browser once with `pnpm --filter @stackr/web exec playwright install chromium`. Set `STACKR_E2E_CHROMIUM` to use another Chromium binary, or `STACKR_E2E_HEADED=1` to watch it run. It is not in CI yet: it has only been run on macOS.
