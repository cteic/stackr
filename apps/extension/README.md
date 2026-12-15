# Stackr Wallet Extension (`@stackr/extension`)

Manifest V3 browser extension for Chrome, Brave, and Chromium browsers. Shares `@stackr/signer`, `@stackr/models`, and `@stackr/services` with the Stackr web and mobile apps.

## Features

- **Unified self-custody vault:** One BIP-39 recovery phrase encrypted with PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM in `chrome.storage.local`, with an idle auto-locking session in `chrome.storage.session`.
- **Multi-chain accounts:** Bitcoin (Taproot P2TR), Stacks (Leather BIP-44), Ethereum (EIP-1193/EIP-6963), Solana, and Sui, with one-click copy and Receive QR codes.
- **Browser-verified origin approvals:** Chrome supplies `sender.origin` directly on every dapp connection and signing request.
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
