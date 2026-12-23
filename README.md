# Stackr

**A cross-chain portfolio tracker and a self-custody wallet, in one monorepo.**

Stackr tracks holdings across Bitcoin, Ethereum, Solana, Stacks and Sui at
[stackr.ie](https://stackr.ie). The same repo ships the wallets that hold the
keys: a browser extension and a phone app. Both sign on the device. Stackr
never holds a key or a recovery phrase.

## What the repo ships

| Part                | Where                                  | What it does                                                                                                                 |
| ------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Portfolio web app   | `apps/web`                             | Balances, activity, liquidation health, markets and charts for connected and watch-only addresses. No account needed.        |
| Accounts and alerts | `apps/web`, `supabase/`, `apps/alerts` | Optional email sign-in. Stores the addresses you ask to be alerted on and sends liquidation alerts by web push.              |
| Extension wallet    | `apps/extension`                       | Manifest V3 wallet for Chromium browsers. Holds an encrypted recovery phrase, signs and broadcasts.                          |
| Mobile wallet       | `apps/mobile`                          | Expo app for iOS and Android. Holds the recovery phrase in the device keystore, signs and broadcasts. Not yet in the stores. |
| Signer              | `packages/signer`                      | Key derivation, signing and the plain-text descriptions the approval prompts show. Shared by both wallets.                   |
| Stackr Link         | `packages/wallet-link`                 | Pairs the phone wallet with the web app over an encrypted channel.                                                           |

## The portfolio, with no account

Connect MetaMask, Phantom, Leather or Slush and your holdings render in
seconds: ETH, ERC-20s, SOL, SPL tokens, BTC, STX, Stacks fungibles, BNS and ENS
names, stacking positions and stablecoins. Or add watch-only addresses for cold
storage, a partner's stack or a trading wallet, with labels and groups.

Watch-only addresses, labels and preferences live in your browser's
`localStorage`. Balances come from public chain data, read either straight from
the browser or through the app's own proxy routes. Nothing about your portfolio
is written to a Stackr database unless you sign in and ask for alerts.

- **Multi-chain by default.** Bitcoin, Ethereum, Solana, Stacks and Sui.
  Stablecoins are first-class.
- **Connected and watch-only in one view.** A hardware wallet, a hot wallet and
  an address you only watch sit in the same list.
- **Realtime market data.** Kraken-backed order book and depth chart, live
  ticks and hand-rolled SVG charts that hold up at 10+ updates a second.
- **Names where addresses blur.** ENS, `.sol` and `.btc` resolution.
- **EUR and USD.** Because Dublin.
- **Mobile-first.** Designed for 375px and up.

## Accounts, and what they store

An account is optional and exists for one feature: liquidation alerts. Sign-in
is an email magic link through Supabase. With an account, the database in
`supabase/migrations/` holds:

- your email address, in Supabase Auth
- the wallet addresses and labels you chose to be alerted on
- your alert subscriptions: protocol, thresholds and cooldown
- your browser's push subscription, so an alert can reach that device
- a log of the alerts sent to you

Every table has row-level security with owner-only policies. The alerts Worker
in `apps/alerts` runs on a five-minute cron, re-reads each subscribed position
and sends a web push when risk crosses a threshold. It is the only holder of
the service-role key and it exposes no HTTP endpoint.

Product analytics are off unless a deployment configures a key and you opt in.
Events carry no addresses, balances, fiat amounts or names. Autocapture and
session replay are off and Do Not Track is respected.

## Where signing happens

The web app holds no keys. It does ask a wallet to sign in two places, and the
signature is always made by the wallet, on your device:

- **Trade.** `/trade` builds Hyperliquid orders and asks your connected EVM
  wallet for an EIP-712 signature on each one, plus a one-off builder-fee
  approval. A paper mode signs nothing.
- **Stackr Link.** A paired phone wallet can be asked to sign a message. The
  request shows on the phone and nothing is signed without approval there.

The two wallets do sign and broadcast transactions. That is their job.

- **Extension.** One BIP-39 phrase, encrypted with PBKDF2-SHA256 (600,000
  iterations) and AES-256-GCM in `chrome.storage.local`. Unlocking puts the
  phrase in `chrome.storage.session`, readable only by the extension's own
  pages, with a 15-minute idle lock. Every site request goes through a
  per-site, per-chain grant and an approval prompt. See
  [apps/extension/README.md](./apps/extension/README.md).
- **Mobile.** The phrase is generated on the phone and kept in the Keychain on
  iOS and the Keystore on Android. Send and phrase reveal ask for the device
  passcode or biometrics first. A build with Privy switched on adds Ethereum
  and Solana accounts held in Privy embedded wallets, tied to an email login.
  The default build has no Privy and no account. See
  [apps/mobile/README.md](./apps/mobile/README.md).

## Trust boundaries

| Boundary                                                   | What crosses it                                                                | What does not                                     |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------- |
| Browser to chain data providers                            | Public addresses, to read balances and activity                                | Keys, phrases                                     |
| Browser to Stackr's proxy routes (`apps/web/src/app/api/`) | Public addresses and read-only RPC calls                                       | Provider API keys, which stay on the server       |
| Browser to Supabase                                        | Email, alert addresses, alert settings, push subscription. Only when signed in | Keys, phrases, balances                           |
| Browser to the card checkout on `/buy`                     | The receiving address you chose, framed from the payment provider              | Keys, phrases, card details to Stackr             |
| Web page to extension                                      | Connect and signing requests, each tied to the origin Chrome reports           | The phrase, and any signature you did not approve |
| Web app to phone wallet (Stackr Link)                      | Public addresses and sign requests, end-to-end encrypted through a relay       | Keys, phrases                                     |
| Wallets to chain nodes                                     | Signed transactions                                                            | Keys, phrases                                     |

[SECURITY.md](./SECURITY.md) has the detail: what the vault protects against,
what it does not, the risks accepted today and how to report a vulnerability.

## Tech

Next.js 16 (App Router) · React 19 · TypeScript strict · Tailwind v4 ·
TanStack Query · Jotai · wagmi + viem · `@solana/wallet-adapter` ·
`@stacks/connect` · custom SVG charts · pnpm workspaces · Turborepo ·
Cloudflare Workers (`@opennextjs/cloudflare`).

## Architecture

Stackr defines one interface per capability and one adapter per chain. The ports
live in `packages/services/src/ports.ts`: `BalanceAdapter`,
`TokenPositionAdapter`, `TransactionAdapter`, `HealthAdapter`, `NftAdapter`,
`PriceAdapter`. The dispatch registries that map a chain onto its adapter
live in `packages/services/src/index.ts`. Adding a chain is a new adapter plus
one registry entry; `balanceAdapters` is declared
`satisfies Record<Chain, BalanceAdapter>`, so a missing adapter is a compile
error rather than a runtime `undefined`. Every adapter returns domain types from
`@stackr/models` and never a vendor payload. That is why one component renders a
position or a transaction from any chain.

Remote data belongs to TanStack Query; client UI state belongs to Jotai. The
dividing line is ownership: if the server owns the value and the app can only ask
for it again, it is a query; if the app owns it and no refetch could produce it,
it is an atom. A balance, a token position or a price is shared, cached,
refetched on a cadence and able to fail, so it gets a key, a `staleTime` and a
retry policy. See [DATA-FETCHING.md](./docs/DATA-FETCHING.md). The selected
currency, hidden balances and the watch-only wallet list are app-owned and never
refetched, so they sit in Jotai atoms where a component subscribes to one value
instead of a whole store. The reasoning is recorded in
[ADR 0022](./docs/DECISIONS/0022-jotai-for-client-state.md).

No provider key ever reaches the browser. Keyed providers are reached through App
Router route handlers under `apps/web/src/app/api/`, and the Solana one is
`apps/web/src/app/api/rpc/solana/route.ts`. It reads `HELIUS_API_KEY`
server-side, with no `NEXT_PUBLIC_` prefix, so the value is never inlined into
the client bundle; the browser only ever calls the same-origin path
`/api/rpc/solana`, resolved in `packages/services/src/sol-rpc.ts`. The route
constrains what it will forward so it cannot serve as an open relay: a read-only
JSON-RPC method allow-list, a 64 KB body cap, a ten-call batch cap, a same-origin
check and a per-client rate limit. With no key configured it forwards to the
public mainnet cluster instead of failing, so local development needs no secret.

## Status

Active development. The portfolio, the alerts service and the extension wallet
are in place. The mobile wallet has not been submitted to the stores. See open
[issues](https://github.com/cteic/stackr/issues) for what's next.

## Local development

See [SETUP.md](./SETUP.md) for prerequisites, install and common commands.

## Licence

Copyright (c) 2026 Pete Watters. Licensed under the MIT License. See [LICENSE](./LICENSE).

Built and maintained by [Pete Watters](https://github.com/pete-watters) in Dublin.
