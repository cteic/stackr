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

Build `apps/extension` as a Manifest V3 browser extension, modelled on Leather, MetaMask, and Phantom. It ships for Chrome and other Chromium browsers only for now; Firefox is not built or tested. The extension reuses `@stackr/signer` for derivation and signing and `@stackr/models` and `@stackr/services` for chain data. The popup is its own small React UI with inline styles; it does not use `@stackr/features` or `@stackr/wallet-ui` yet.

#### Vault and custody boundary

- **Encrypted vault at rest:** The BIP-39 mnemonic is encrypted with AES-256-GCM using a key derived via PBKDF2-SHA256 (600,000 iterations, unique random salt and IV) and persisted in `chrome.storage.local`. A stored vault whose iteration count is not a whole number from 600,000 to 10,000,000 is refused, so a tampered record cannot weaken or stall unlock.
- **Unlocked session (accepted trade-off):** While unlocked, the plaintext mnemonic is held in `chrome.storage.session`. The worker sets that area to `TRUSTED_CONTEXTS`, so only the worker and the extension's own pages can read it; content scripts and web pages cannot. We accept this because an MV3 worker is stopped after about 30 seconds idle and loses its memory: holding the phrase in session storage is what keeps the wallet unlocked across those restarts. The area is cleared when the browser closes.
- **Auto-lock:** An idle timer of 15 minutes. Unlocking starts it. User actions start it again: approving or rejecting a request, removing a site, quoting, confirming or re-checking a send. Reading wallet state does not, because the prompt window reads it whenever a site queues a request, and a site must not be able to keep the wallet unlocked. When it fires, the session copy is removed, open send quotes and kept signed transactions are dropped, every waiting dapp request is rejected, and connected sites' tabs are told so their Ethereum provider emits `accountsChanged` with `[]`. The timer is not configurable yet.
- **Keys stay in the extension:** The mnemonic is never written to `localStorage`, logs, or analytics, and never reaches content scripts or pages. JavaScript strings cannot be wiped, so we make no claim that key material is zeroed in memory.

#### MV3 process model

| Surface                   | Runtime context                                            | Responsibilities                                                                                                                                            |
| ------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Background service worker | Extension service worker                                   | Owns the vault, the RPC router, per-origin per-chain grants, the request queue, send quotes, and the prompt window.                                         |
| Content bridge            | Isolated world (`content_scripts`)                         | Relays `window.postMessage` requests with `chrome.runtime.sendMessage`, and tells the page when a grant is removed.                                         |
| Inpage provider           | Page main world (`content_scripts` with `"world": "MAIN"`) | Exposes provider globals (EIP-1193 + EIP-6963, a Leather-style provider, a Phantom-style Solana shim, Sui) with no access to vault state or extension APIs. |
| Popup and prompt window   | Extension pages (React)                                    | Accounts, sends, activity, lock and unlock, backup, and readable signing prompts. One prompt window is reused for all waiting requests.                     |

#### Provider injection

The manifest lists two content scripts for the same pages, both at `document_start`. `inpage.js` runs in the page's main world. `content.js` runs in the isolated world and is the only script that can reach the worker.

- **No web-accessible file:** Earlier builds injected `inpage.js` with a `<script>` tag, so it was listed in `web_accessible_resources` for every HTTPS site. Any site could then fetch `chrome-extension://<id>/inpage.js` to learn that Stackr is installed. The extension now lists no web-accessible resources, and that fetch fails.
- **Before page scripts:** A main-world content script at `document_start` runs before the page's first script, so a dapp that reads `window.ethereum` or `window.btc` early sees Stackr. The script tag loaded asynchronously and could lose that race.
- **Same channel:** Main-world scripts get no extension APIs. The provider still talks only through `window.postMessage` to the isolated-world bridge, which keeps its sender and origin checks, and the worker still trusts only Chrome's `sender.origin`.
- **Minimum Chrome 111:** `"world": "MAIN"` in the manifest needs Chrome 111. That is the manifest's `minimum_chrome_version`, and the build targets the same version. The other floors are lower: `chrome.storage.session` and `setAccessLevel` need Chrome 102.
- **Still detectable:** A site can still tell a wallet is present by reading the globals it installs, such as `window.stackr` or the `isStackr` flags. That is inherent to an injected provider. This change removes the file-probe route, not wallet detection as a whole.

Messaging is one-shot `chrome.runtime.sendMessage`, not long-lived ports. Each request carries an id; the page side times a request out after 10 minutes.

#### Origin trust and grants

Chrome fills in `sender.origin` and `sender.url` on every runtime message. The worker binds grants and prompts to that origin, never to page-supplied metadata. That closes the unverified-peer origin gap inherent in QR-paired remote signing.

- **Popup channel:** Commands that unlock, reveal the phrase, approve requests or move funds are accepted only from the popup page: the sender id must match, `sender.origin` must be `chrome-extension://<id>`, and the `url` must be `popup.html`. A content script shares the extension id but its `url` and `origin` are the web page's, so it is refused. `sender.tab` is not used for this check because the prompt window is itself a tab.
- **Grants per origin per chain:** A connect request shares only the chains it names. `eth_requestAccounts` shares Ethereum, `sol_connect` shares Solana, Leather `getAddresses` shares Bitcoin and Stacks. The prompt lists exactly what is shared. A signing request needs a grant for its own chain. Grants are stored in `chrome.storage.local`, so they survive the worker stopping, and are written only after address derivation succeeds. A connect whose site was removed while it was being approved does not grant.
- **Storage access:** `chrome.storage.local` is open to content scripts by default, so the worker sets it to `TRUSTED_CONTEXTS` at every start (Chrome 102+). If that call fails, the worker ignores stored grants and sites must connect again. Stored grants are re-checked on load: the key must be a valid site origin and the value a list of known chains. Content scripts read no storage.
- **Site events:** The worker remembers which tabs each site used the wallet from, in session storage. When a site is removed, or the wallet locks, it sends the event with `chrome.tabs.sendMessage` to that site's tabs only, which needs no extra permission. The content script forwards it to the page only if the tab still shows that site.
- **Request queue:** Waiting requests are listed in `chrome.storage.session`. A request cannot outlive its worker, because the page's message channel closes with it, so a restarted worker drops any it finds. A site may have five requests waiting. A request expires with 4900 after 10.5 minutes, just after the page stops waiting, which frees its slot. Revoking a site rejects its waiting requests; locking rejects all of them. Approving claims the request before any await, then re-checks the unlock state and the grant, so two clicks run it once. Closing the prompt window rejects what is waiting.
- **Warnings:** Wallet warnings travel in their own field, filled only from the signer's own warning lines. Site text, such as a message that starts with `WARNING:`, is shown as quoted text and never in the "Check before approving" box.
- **Locked wallet:** A connect request on a locked wallet opens the prompt on the unlock screen and waits there. Signing requests on a locked wallet are refused. `eth_accounts` returns `[]` while locked.
- **Provider errors:** Errors carry EIP-1193 codes: 4001 user rejected, 4100 unauthorized or locked, 4200 unsupported method, 4900 disconnected, plus JSON-RPC -32602, -32603 and -32002 (too many waiting). The Leather-style provider rejects with a JSON-RPC 2.0 error response.
- **Development hosts:** The production manifest runs on HTTPS pages only. `build:dev` adds `http://localhost` and `http://127.0.0.1` for local dapps and the E2E check.

#### Providers that ship

| Chain | Global                                                   | Methods                                                                                       |
| ----- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| BTC   | `LeatherProvider`, `window.btc`, `window.stackr.btc`     | `getAddresses`, `btc_getAddresses`, `signMessage` (BIP-322), `btc_signMessage`, `signPsbt`    |
| STX   | `StacksProvider` (Leather-style), `window.stackr.stacks` | `stx_getAddresses`, `stx_signMessage`, `stx_signTransaction`                                  |
| ETH   | EIP-1193 + EIP-6963, `window.ethereum`                   | `eth_requestAccounts`, `eth_accounts`, `eth_chainId`, `personal_sign`, `eth_signTypedData_v4` |
| SOL   | Phantom-style `window.phantom.solana`                    | `connect`, `disconnect`, `signMessage`, `signTransaction` (legacy and v0 message bytes)       |
| SUI   | `window.stackr.sui`                                      | `getAddress`, `signMessage`                                                                   |

Not built yet: Wallet Standard registration for Solana and Sui, `signAndSendTransaction`, `signAllTransactions`, `eth_sendTransaction`, Stacks contract calls and structured messages, and BTC `sendTransfer`. Sites that only discover wallets through Wallet Standard will not see Stackr.

#### Sends from the popup

The worker builds a quote before the user confirms: fee, fee rate, inputs, change and total debit for BTC; fee and total for STX; likely fee, max fee and total for ETH; the base fee for SOL; the gas budget as the max fee for SUI. The quote is signed as shown: a fee that rose past it is refused, and the user reviews again. A quote signs at most once and expires after five minutes.

- **BTC coin protection:** With no Ordinals or Runes indexer configured, BTC sends use the size rule: only confirmed coins above 10,000 sats are spent. The prompt shows the notice and the user must tick an acknowledgement for each send. A configured indexer that fails blocks BTC sends.
- **Broadcast results:** A broadcast is accepted, rejected (not sent, with the node's reason), or uncertain. An uncertain send keeps its signed bytes; the popup disables Confirm and offers Check again, which re-sends those same bytes instead of signing a new transaction. Check again uses the re-broadcast calls, which never report `rejected`: a node refuses bytes it already has, so a refusal is looked up on chain and stays uncertain unless found. Confirm stays disabled unless the result is accepted. Signed bytes are dropped on lock, on a new or imported wallet, and after 30 minutes.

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

- Signing and chain data (`@stackr/signer`, `@stackr/models`, `@stackr/services`) are shared across Web, Mobile, and the Browser Extension. The extension popup does not share UI with the other apps yet.
- Browser-verified `sender.origin` gives desktop dapp signing a stronger origin trust boundary than QR-paired sessions.
- Users get one 12-word BIP-39 phrase covering BTC, STX, ETH, SOL, SUI, and Hyperliquid with no mandatory third-party auth vendor.
- Hyperliquid read-only telemetry integrates into Portfolio and Liquidation Health across all three surfaces immediately, while Phase 2 trading ships on Web and Extension without putting mobile store approval at risk.

**Negative / trade-offs:**

- Manifest V3 service workers are stopped after idle periods. Grants live in `chrome.storage.local` and the unlocked phrase in `chrome.storage.session`, so both survive a restart; a request that was waiting when the worker stopped is dropped, and the site must ask again.
- Holding the phrase in `chrome.storage.session` while unlocked means anything running with extension privileges can read it during that time. We accept this instead of asking for the password after every worker restart.
- PBKDF2 at 600,000 iterations introduces noticeable latency (~100-300 ms depending on CPU) on vault unlock and creation, which is an intentional trade-off against offline brute-force cracking.
- Without Privy in v1, first-time users who want recovery across devices must complete a seed-phrase backup; deferred backup prompts and recovery-phrase verification remain critical UX.
- Keeping Hyperliquid order entry off Mobile v1 means mobile users monitor positions and liquidation risk on the phone but execute perp orders from desktop Web or the Extension until store compliance permits otherwise.
- Chrome and Chromium browsers only for now. Firefox support would add packaging and QA surface (background scripts instead of a service worker, different storage-area access rules).

## Notes

- **Related ADRs:** ADR [0013](./0013-controller-messenger-pattern-spike.md) (controller/messenger pattern relevant to background service-worker state isolation), ADR [0016](./0016-data-architecture-portfolio-and-liquidation-health.md) (liquidation health data model), ADR [0018](./0018-features-view-model-layer.md) (shared view-models), ADR [0020](./0020-native-wallet-expo-tamagui.md) (Expo + Tamagui mobile wallet, whose mandatory Privy split for v1 is superseded here).
- **Follow-up work:**
  - Add EIP-712 typed-data signing (`signTypedData`) support to `@stackr/signer` for Hyperliquid L1 actions and `eth_signTypedData_v4`.
  - Add keyless `api.hyperliquid.xyz/info` service adapters in `@stackr/services` for markets, funding, candles, L2 depth, and open perp positions.
  - Scaffold `apps/extension` (MV3 build, PBKDF2 + AES-256-GCM vault, BTC/STX provider injection first). Done.
  - Register Stackr through Wallet Standard for Solana and Sui, and add `signAndSendTransaction`.
  - Configure an Ordinals and Runes indexer so BTC sends no longer rely on the size rule.
  - Track opt-in Hyperliquid Builder Code fee disclosure and configuration under issue #122.
