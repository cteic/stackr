# Stackr Wallet: store listing copy

Draft copy for App Store Connect and the Google Play Console. Nothing here has
been submitted. Every factual claim is taken from the privacy policy
(`apps/web/src/app/privacy/page.tsx`), the non-custodial notice
(`packages/ui/src/non-custodial-notice.tsx`),
[ADR 0020](../../../docs/DECISIONS/0020-native-wallet-expo-tamagui.md), and
[ADR 0024](../../../docs/DECISIONS/0024-browser-extension-and-hyperliquid-dex.md).
If the app changes, change those first and then this file, not the other way
round.

Character limits are the stores' own and are respected below.

## Identity

| Field               | Value                         |
| ------------------- | ----------------------------- |
| App name (30 max)   | Stackr Wallet                 |
| Subtitle (30 max)   | Multi-chain self-custody keys |
| Bundle id / package | `ie.stackr.wallet`            |
| Seller / developer  | cteic                         |
| Primary category    | Finance                       |
| Secondary category  | Utilities                     |
| Support URL         | https://stackr.ie/support     |
| Marketing URL       | https://stackr.ie             |
| Privacy policy URL  | https://stackr.ie/privacy     |
| Terms URL           | https://stackr.ie/terms       |
| Support email       | support@stackr.ie             |
| Copyright           | 2026 cteic                    |

## Promotional text (App Store, 170 max, editable without a new build)

> Bitcoin, Stacks, Ethereum, Solana and Sui in one self-custody wallet and
> portfolio tracker. Keys are created on your phone with no account or email
> required.

## Short description (Google Play, 80 max)

> Self-custody wallet & portfolio for BTC, STX, ETH, SOL and SUI. Keys stay
> local.

## Full description (both stores, 4000 max)

> Stackr Wallet is a self-custody multi-chain wallet and portfolio tracker for
> Bitcoin, Stacks, Ethereum, Solana and Sui. Your keys are generated on your
> device from a standard BIP-39 recovery phrase and never leave it. Stackr
> cannot access, move or recover your funds.
>
> ONE WALLET, FIVE CHAINS, ZERO ACCOUNT REQUIRED
> Create a local wallet in one tap or restore an existing 12- or 24-word BIP-39
> recovery phrase. No email address, no sign-up and no third-party login wall.
> Hold and inspect balances across Bitcoin (Taproot), Stacks, Ethereum, Solana
> and Sui on a single screen, priced in USD, EUR, GBP, JPY, CAD or AUD.
>
> SEND, RECEIVE AND TRACK COLD STORAGE
> Receive on any of the five chains with a scannable QR code and one-tap copy.
> Send Bitcoin and Stacks directly from your phone with live fee estimation,
> device passcode or biometric authentication, and hold-to-confirm protection. Add external watch-only
> addresses for cold storage or hardware wallets to see your whole portfolio in
> one place without exposing private keys.
>
> SIGNING YOU CAN READ
> Every signing request shows where it came from, which chain it touches and
> what it actually says, in plain language rather than a wall of hex. Reject is
> the default action. Nothing is signed without explicit confirmation.
>
> PAIRS WITH STACKR ON THE WEB
> Scan the code on stackr.ie and your public addresses appear on your web
> dashboard alongside any addresses you already watch. Pairing traffic is
> end-to-end encrypted before it reaches our relay. The website never receives
> your recovery phrase or private keys.
>
> KEYS STAY IN HARDWARE-BACKED STORAGE
> Your recovery phrase lives in the Secure Enclave and Keychain on iPhone, and
> in the Keystore on Android. It is never sent to a server, never written to
> logs, and sensitive screens enable OS capture protection (screenshots on Android and screen recording on iOS). Because
> every account derives from a standard BIP-39 phrase, you can restore your
> wallet in any compatible self-custody wallet at any time.
>
> WHAT THIS APP IS NOT
> Stackr Wallet is not an exchange. There is no in-app trading, no swapping, no
> buying or selling of cryptocurrency, and no in-app purchase of any kind. It does
> not custody your assets and it does not mine.
>
> PRIVACY
> No analytics SDK ships in this app. To show balances and prices, the app sends
> the public addresses in your wallet to blockchain data providers. Those
> addresses are already public on their blockchains. Your keys and recovery
> phrase never leave your device.
>
> Operated by cteic, Ireland. Questions: support@stackr.ie
> Privacy policy: https://stackr.ie/privacy
> Terms: https://stackr.ie/terms

## Keywords (App Store, 100 max, comma separated, no spaces)

```
crypto,bitcoin,stacks,ethereum,solana,sui,self-custody,portfolio,bip39,taproot,signer,seed
```

90 characters. "Wallet" is left out on purpose: it is already in the app name,
which Apple indexes separately, so repeating it wastes the budget.

## App Review notes (App Store Connect, Review Information)

Paste this into the App Review notes field on the build.

> Stackr Wallet is a non-custodial self-custody wallet and portfolio tracker.
>
> - Keys are generated locally on the device from a standard BIP-39 phrase and
>   stored in the Secure Enclave and Keychain. They are never transmitted to our
>   servers. We cannot access, move, freeze or recover a user's funds.
> - There is no exchange function in the iOS binary. The app does not buy, sell,
>   swap or trade cryptocurrency, and it offers no in-app purchase. Guideline
>   3.1.5(ii) and 3.1.5(iii) do not apply.
> - Guideline 3.1.5(i): this app is submitted by cteic, enrolled in the Apple
>   Developer Program as an organisation, as the guideline requires of apps that
>   facilitate virtual currency storage.
> - The app does not mine cryptocurrency on the device.
>
> To review the app (default local BIP-39 build with `EXPO_PUBLIC_PRIVY_APP_ID`
> and `EXPO_PUBLIC_PRIVY_CLIENT_ID` unset): no account or demo credentials are
> required. Tap "Create new wallet" on the welcome screen to generate a fresh
> local wallet on-device, or tap "Restore existing phrase" to import any standard
> 12-word BIP-39 test phrase. (If a build is compiled with Privy enabled, include
> a reviewer email login in App Store Connect alongside these notes.) No funding
> is required to inspect Balance, Activity, Receive QR, Watch-only portfolio,
> Settings, and Backup & keys. Backup & keys and Send ask for device passcode or
> Face ID before revealing keys or signing, which is expected behaviour.

## Apple privacy nutrition labels (App Privacy)

Apple's question is "does the app or its third-party SDKs collect this". These
answers apply to the default local BIP-39 build (with Privy disabled).

| Data type                           | Collected | Linked to the user | Used for tracking | Purpose           | Why                                                                                                                                                                                               |
| ----------------------------------- | --------- | ------------------ | ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contact Info: Email Address         | No        | n/a                | No                | n/a               | No account or email is required for local self-custody onboarding.                                                                                                                                |
| Identifiers: User ID                | No        | n/a                | No                | n/a               | No central user account or session ID is issued.                                                                                                                                                  |
| Other Data: public wallet addresses | Yes       | No                 | No                | App Functionality | Sent to blockchain data providers to read balances and activity, and to the Link relay when pairing with stackr.ie. Apple has no blockchain-address category, so Other Data is the honest bucket. |
| Identifiers: Device ID              | No        | n/a                | No                | n/a               | No advertising or device identifier is read.                                                                                                                                                      |
| Usage Data                          | No        | n/a                | No                | n/a               | No analytics SDK is bundled in this app.                                                                                                                                                          |
| Diagnostics                         | No        | n/a                | No                | n/a               | No crash or performance reporting SDK is bundled.                                                                                                                                                 |
| Financial Info                      | No        | n/a                | No                | n/a               | No payment details are taken. Balances are read from public chains and are not sent to us.                                                                                                        |
| Location, Contacts, Photos, Health  | No        | n/a                | No                | n/a               | Never requested. The camera is used only to scan a pairing code, and the frames are not stored or transmitted.                                                                                    |

App Tracking Transparency: no. The app does not track users across apps or
websites owned by other companies, so no ATT prompt is required.

## Google Play data safety form

Play's definition of "collected" is "transmitted off the device", which is
narrower than most people assume and is the definition used here.

| Question                                 | Answer                                                                                 |
| ---------------------------------------- | -------------------------------------------------------------------------------------- |
| Does the app collect or share user data? | Yes                                                                                    |
| Is all data encrypted in transit?        | Yes                                                                                    |
| Can users request data deletion?         | Yes, by emailing support@stackr.ie. Deletion is described at https://stackr.ie/privacy |
| Committed to the Play Families policy?   | Not applicable. The app is not directed at children.                                   |
| Independent security review              | No                                                                                     |

Data types to declare (default local BIP-39 build):

| Data type                                   | Collected | Shared | Required | Purpose           | Note                                                                                                                                        |
| ------------------------------------------- | --------- | ------ | -------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Financial info: Other financial info        | Yes       | Yes    | Required | App functionality | Public wallet addresses, sent to blockchain data providers to read balances and activity. The addresses are already public on their chains. |
| Personal info: Email address / User IDs     | No        | No     | n/a      | n/a               | Not collected when using local self-custody wallet creation.                                                                                |
| App activity, App info and performance      | No        | No     | n/a      | n/a               | No analytics, crash or performance SDK is bundled.                                                                                          |
| Device or other IDs                         | No        | No     | n/a      | n/a               | Not read.                                                                                                                                   |
| Photos and videos                           | No        | No     | n/a      | n/a               | The camera scans a pairing code; frames are not stored or sent.                                                                             |
| Location, Contacts, Messages, Health, Files | No        | No     | n/a      | n/a               | Never requested.                                                                                                                            |

Say plainly in the form's free-text field, and in the listing itself: private
keys and recovery phrases are generated on the device, are stored in the Android
Keystore, and are never collected, shared or transmitted.

## Still to decide before submission

| Item                                | Needs                                                                                                                                                                                                                               |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Screenshots                         | 6.7 inch and 6.5 inch iPhone sets for Apple, phone set for Play. Needs a build on a device or simulator.                                                                                                                            |
| Age rating answers                  | Apple's questionnaire and Play's content rating questionnaire both ask whether the app enables financial transactions. Answer once, consistently, with the actual behaviour: the app signs transactions, it does not sell anything. |
| Play Financial Features declaration | Google requires a declaration form for software crypto wallets, and asks for company details. Account action.                                                                                                                       |
| Export compliance                   | `ITSAppUsesNonExemptEncryption: false` is set in `apps/mobile/app.json` for standard HTTPS/keychain crypto; confirm against App Store Connect wording on first upload.                                                              |
