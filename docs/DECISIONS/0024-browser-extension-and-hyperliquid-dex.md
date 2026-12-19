# 0024: Browser extension wallet, Hyperliquid DEX, and unified BIP-39 custody

- **Status:** Accepted
- **Date:** 2026-12-15
- **Supersedes:** 0020 (mandatory Privy onboarding and per-chain key split for v1)
- **Refs:** ADR [0013](./0013-controller-messenger-pattern-spike.md), ADR [0018](./0018-features-view-model-layer.md), ADR [0020](./0020-native-wallet-expo-tamagui.md), issue #122

## Context

ADR 0020 moved Stackr from a watch-only portfolio tracker into a native mobile signer (`apps/mobile`) across BTC, ETH, SOL, STX, and SUI, paired with `stackr.ie` via QR-linked sessions (`@stackr/wallet-link`). Three practical limits surfaced as that architecture moved toward shipping:

1. **Desktop dapp signing needs a browser extension.** QR-paired signing works for `stackr.ie`, but third-party dapps on desktop expect injected browser providers (Leather, MetaMask, Phantom, Slush). Worse, a remote relay cannot cryptographically prove which origin initiated a sign request: the pairing page self-reports its origin.
2. **Perpetual and spot trading belongs on a non-custodial venue, not behind mobile store review.** Users watching multi-chain balances and liquidation health want native visibility into Hyperliquid positions and a non-custodial path to trade. Shipping leveraged perpetual order entry inside an initial iOS App Store or Google Play binary risks immediate rejection under Apple App Store Review Guideline 3.1.5(ii) and regional derivatives licensing holds.
3. **Splitting keys between Privy and local BIP-39 breaks portability and stalls review.** ADR 0020 put ETH and SOL in Privy embedded wallets while deriving BTC, STX, and SUI locally via `@stackr/signer`. That left users without a single portable recovery phrase across mobile, desktop extension, and third-party wallets, and put an email-OTP login wall directly in front of App Store reviewers.

Stackr already isolates its core logic in platform-independent workspace packages (`@stackr/signer`, `@stackr/models`, `@stackr/services`, `@stackr/features`, `@stackr/wallet-ui`). Extending to a desktop browser extension and Hyperliquid requires new surface boundaries, not duplicated domain logic.

## Decision

### 1. Stackr Browser Extension (`apps/extension`, Manifest V3)

Build `apps/extension` as a Manifest V3 browser extension targeting Chrome, Brave, and Firefox, modelled on Leather, MetaMask, and Phantom. The extension reuses roughly 90% of the existing monorepo: `@stackr/signer` for derivation and signing, `@stackr/models` and `@stackr/services` for chain data, `@stackr/features` for view-models, and `@stackr/wallet-ui` rendered to the web DOM through Tamagui.

#### Vault and custody boundary

- **Encrypted vault at rest:** The BIP-39 mnemonic is encrypted with AES-256-GCM using a key derived via PBKDF2-SHA256 (600,000 iterations, unique random salt and IV) and persisted in `chrome.storage.local`.
- **Session key lifecycle:** On unlock, the derived symmetric key lives only in `chrome.storage.session` (in-memory in MV3, cleared on browser exit) with a configurable idle auto-lock alarm that wipes the session key and locks the vault.
- **Zero plaintext leakage:** No plaintext mnemonic, seed, or private key ever touches `localStorage`, console logs, analytics, or content scripts. `@stackr/signer` derives keys just-in-time and zeroes key buffers on every exit path.

#### MV3 process model

| Surface                   | Runtime context                               | Responsibilities                                                                                                                               |
| ------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Background Service Worker | Extension service worker                      | Owns the encrypted vault, RPC method router, per-origin permission grants, and serialised approval queue (following ADR 0013 state isolation). |
| Content bridge            | Isolated world (`content_scripts`)            | Bridges `window.postMessage` from the page to `chrome.runtime.connect` ports on the service worker; validates message framing and shape.       |
| Inpage provider           | Page `MAIN` world (`chrome.scripting`)        | Exposes chain-standard provider globals and Wallet Standard registrations with zero access to vault state or extension APIs.                   |
| Popup and approval window | Extension DOM (`@stackr/wallet-ui` + Tamagui) | Portfolio, account switching, vault lock/unlock, and human-readable signing prompts with reject as the default-weight action.                  |

#### Origin trust advantage

Chrome, Brave, and Firefox populate `sender.origin` (and `sender.url`) on every `chrome.runtime` port and message from the browser's own process model. The service worker binds permissions and renders approval prompts strictly from this browser-verified origin, never from page-supplied metadata. That closes the unverified-peer origin gap inherent in QR-paired remote signing.

#### Chain-by-chain provider injection standards

Provider injection ships in phases, prioritising Bitcoin and Stacks first to match Stackr's deepest chain support:

| Phase   | Chain | Standard / global                                | Initial methods                                                                                           |
| ------- | ----- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| Phase 1 | BTC   | WBIP-004 / `LeatherProvider` / `window.btc`      | `getAddresses`, `signPsbt`, `signMessage`, `sendTransfer`                                                 |
| Phase 2 | STX   | SIP-030 `StacksProvider`                         | `stx_getAddresses`, `stx_transferStx`, `stx_callContract`, `stx_signMessage`, `stx_signStructuredMessage` |
| Phase 3 | ETH   | EIP-1193 + EIP-6963 multi-provider discovery     | `eth_requestAccounts`, `personal_sign`, `eth_signTypedData_v4`, `eth_sendTransaction`                     |
| Phase 4 | SOL   | Solana Wallet Standard (`@wallet-standard/base`) | `standard:connect`, `solana:signMessage`, `solana:signTransaction`, `solana:signAndSendTransaction`       |
| Phase 4 | SUI   | Sui Wallet Standard (`@mysten/wallet-standard`)  | `standard:connect`, `sui:signPersonalMessage`, `sui:signTransaction`, `sui:signAndExecuteTransaction`     |

### 2. Hyperliquid DEX integration (Perps and Spot)

#### Non-custodial architecture

Hyperliquid L1 authenticates user accounts with standard EVM secp256k1 keys (`m/44'/60'/0'/0/0`), which `@stackr/signer` already derives for `eth`. Every trading and account action is an EIP-712 typed-data signature (`signTypedData`) posted directly from the client to `api.hyperliquid.xyz/exchange`. Stackr holds no custody, stores no exchange API secrets, and relays no funds through a Stackr backend.

#### Phased rollout

- **Phase 1 (Read-only across Web, Extension, and Mobile):** Keyless queries to `api.hyperliquid.xyz/info` for perpetual and spot markets, funding rates, OHLCV candles, L2 order-book depth, and per-address open positions and liquidation prices. Open perp positions and liquidation distances surface directly inside Portfolio and Liquidation Health.
- **Phase 2 (Non-custodial trading on Web and Extension):** EIP-712 signed limit, market, take-profit/stop-loss, and cancel actions against `api.hyperliquid.xyz/exchange`, optional Arbitrum USDC bridge deposit and withdrawal flows, and opt-in transparent Builder Code fees (tracked in issue #122).

#### Store compliance guardrail

Native leveraged perpetual futures order entry MUST NOT ship inside the initial iOS App Store or Google Play mobile wallet binary. Apple App Store Review Guideline 3.1.5(ii) and equivalent Play Store financial-services policies block unapproved exchange and derivatives trading apps and trigger jurisdictional licensing holds.

Mobile v1 stays focused on:

- Self-custody BTC and STX Send, Receive, Backup, and Restore.
- Multi-chain read-only portfolio tracking, including Hyperliquid open position and liquidation-health monitoring.

Full non-custodial Hyperliquid order execution ships on Web and the Browser Extension first.

### 3. Unified local BIP-39 seed strategy

Supersede ADR 0020's mandatory Privy split for v1. Both `apps/mobile` (hardware-backed Keychain/Keystore via `expo-secure-store`) and `apps/extension` (PBKDF2 + AES-256-GCM vault in `chrome.storage.local`) derive all five chains and Hyperliquid from a single local 12-word BIP-39 mnemonic through `@stackr/signer`:

| Chain / Venue    | Curve     | Derivation path       | Ecosystem compatibility            |
| ---------------- | --------- | --------------------- | ---------------------------------- |
| BTC              | secp256k1 | `m/86'/0'/0'/0/0`     | Taproot (BIP-86), Leather / Xverse |
| STX              | secp256k1 | `m/44'/5757'/0'/0/0`  | SIP-005, Leather                   |
| ETH, Hyperliquid | secp256k1 | `m/44'/60'/0'/0/0`    | BIP-44, MetaMask / Hyperliquid L1  |
| SOL              | ed25519   | `m/44'/501'/0'/0'`    | SLIP-0010, Phantom / Solflare      |
| SUI              | ed25519   | `m/44'/784'/0'/0'/0'` | SLIP-0010, Slush / Sui Wallet      |

Why this replaces the mandatory Privy split in v1:

- **One portable recovery phrase:** A single 12-word phrase moves cleanly between Stackr Mobile, Stackr Extension, and standard ecosystem wallets without splitting ETH/SOL away from BTC/STX/SUI.
- **Clean store review:** Removing mandatory Privy email-OTP onboarding eliminates login-wall friction and demo-credential hurdles during App Store and Play Store review.
- **No third-party auth lock-in:** Core self-custody works offline from first launch. Privy (or passkey/social recovery) remains an optional future onboarding mode rather than a required dependency.

## Consequences

**Positive:**

- Roughly 90% of domain logic, signing, and wallet UI (`@stackr/signer`, `@stackr/models`, `@stackr/services`, `@stackr/features`, `@stackr/wallet-ui`) is shared across Web, Mobile, and the Browser Extension.
- Browser-verified `sender.origin` gives desktop dapp signing a stronger origin trust boundary than QR-paired sessions.
- Users get one 12-word BIP-39 phrase covering BTC, STX, ETH, SOL, SUI, and Hyperliquid with no mandatory third-party auth vendor.
- Hyperliquid read-only telemetry integrates into Portfolio and Liquidation Health across all three surfaces immediately, while Phase 2 trading ships on Web and Extension without putting mobile store approval at risk.

**Negative / trade-offs:**

- Manifest V3 service workers are ephemeral and can be terminated after idle periods; pending approval queues and session-unlock state must survive worker restarts via `chrome.storage.session` rather than module globals.
- PBKDF2 at 600,000 iterations introduces noticeable latency (~100-300 ms depending on CPU) on vault unlock and creation, which is an intentional trade-off against offline brute-force cracking.
- Without Privy in v1, first-time users who want recovery across devices must complete a seed-phrase backup; deferred backup prompts and recovery-phrase verification remain critical UX.
- Keeping Hyperliquid order entry off Mobile v1 means mobile users monitor positions and liquidation risk on the phone but execute perp orders from desktop Web or the Extension until store compliance permits otherwise.
- Maintaining Firefox and Chromium MV3 manifests adds packaging and QA surface (differences in background scripts/service-worker support and `chrome.scripting` registration).

## Notes

- **Related ADRs:** ADR [0013](./0013-controller-messenger-pattern-spike.md) (controller/messenger pattern relevant to background service-worker state isolation), ADR [0016](./0016-data-architecture-portfolio-and-liquidation-health.md) (liquidation health data model), ADR [0018](./0018-features-view-model-layer.md) (shared view-models), ADR [0020](./0020-native-wallet-expo-tamagui.md) (Expo + Tamagui mobile wallet, whose mandatory Privy split for v1 is superseded here).
- **Follow-up work:**
  - Add EIP-712 typed-data signing (`signTypedData`) support to `@stackr/signer` for Hyperliquid L1 actions and `eth_signTypedData_v4`.
  - Add keyless `api.hyperliquid.xyz/info` service adapters in `@stackr/services` for markets, funding, candles, L2 depth, and open perp positions.
  - Scaffold `apps/extension` (MV3 build, PBKDF2 + AES-256-GCM vault, BTC/STX provider injection first).
  - Track opt-in Hyperliquid Builder Code fee disclosure and configuration under issue #122.
