# Security

Stackr ships a portfolio web app and two wallets that hold recovery phrases.
This file says what is in scope, what the wallets protect against, what they do
not, and which risks are accepted today.

## Reporting a vulnerability

Use the repository's **Security** tab and choose **Report a vulnerability**.
That opens a private report only the maintainers can read. Do not open a public
issue for a security problem.

Include what you found, how to reproduce it and what an attacker gains. Please
give us time to ship a fix before you publish.

Never test against funds or accounts that are not yours. Do not send a real
recovery phrase in a report.

## Scope

In scope:

- the extension wallet (`apps/extension`)
- the mobile wallet (`apps/mobile`)
- the signer and the approval-prompt descriptions (`packages/signer`)
- Stackr Link pairing (`packages/wallet-link`)
- the web app at stackr.ie, its proxy routes and its accounts (`apps/web`)
- the alerts Worker and the database policies (`apps/alerts`, `supabase/`)

Out of scope:

- third-party wallets, chain nodes, data providers and the payment provider
  framed on `/buy`
- attacks that need a device or browser profile the attacker already controls
- denial of service against public RPC endpoints
- findings from automated scanners with no demonstrated impact

## What the wallets hold

Both wallets generate a BIP-39 recovery phrase on the device with
`@scure/bip39` and derive every account from it. Stackr's servers never receive
a phrase, a private key or a signature you did not ask a site to receive.

**Extension.** The phrase is encrypted with a key derived from your password:
PBKDF2-SHA256 at 600,000 iterations, then AES-256-GCM with a random salt and
IV. The ciphertext sits in `chrome.storage.local`. A stored vault below the
iteration floor is refused. While unlocked, the phrase sits in
`chrome.storage.session`, limited to the extension's own contexts, and is
cleared after 15 idle minutes or when the browser closes.

**Mobile.** The phrase is stored with `expo-secure-store`: the Keychain on iOS
and the Keystore on Android. Send and phrase reveal ask for the device passcode
or biometrics first.

## What the vault protects against

- **Someone who copies the extension's storage from disk** while the wallet is
  locked. They get ciphertext and must guess the password at 600,000 PBKDF2
  iterations a try.
- **A web page asking for more than it was granted.** The origin of every
  request comes from Chrome, never from the page. Grants are per site and per
  chain, and every signature needs an approval prompt.
- **A web page reading wallet storage.** Local and session storage are limited
  to the extension's own contexts. The extension exposes no web-accessible
  files.
- **A request the wallet cannot describe.** Bitcoin, Stacks and Solana
  transactions are decoded for the prompt. One that cannot be shown in full is
  refused, never shown as a blind approval.
- **Another app on the phone reading the phrase.** The Keychain and Keystore
  keep it out of reach of other apps on a device that is not jailbroken or
  rooted.

## What it does not protect against

- **A weak extension password.** The vault is only as strong as the password.
  There is no rate limit on offline guessing beyond the cost of PBKDF2.
- **Malware on the device, a malicious browser extension with debugger or
  native access, or a compromised browser.** While the extension is unlocked
  the phrase is in session storage and in memory.
- **A jailbroken or rooted phone,** or anyone who knows the phone's passcode.
- **Approving a harmful request.** The prompt shows what is being signed. It
  cannot judge whether the site is honest.
- **Losing the recovery phrase.** There is no recovery. Nobody at Stackr can
  restore, move or freeze funds.
- **Memory inspection after signing.** Byte buffers that hold a seed or a
  private key are wiped after each call. The recovery phrase, and the hex
  private key the Ethereum and Stacks libraries need, are JavaScript strings.
  Strings cannot be wiped and are left to the garbage collector.

## Accepted risks

These are known and not yet removed. Each one is a decision, not an oversight.

**The web app's content security policy allows inline scripts.**
`apps/web/next.config.ts` sets `script-src 'self' 'unsafe-inline'` in
production, because the deployment target has no nonce pipeline for Next's
inline bootstrap scripts. An HTML injection on stackr.ie would therefore run as
script on the origin that holds the Supabase session, the watch list and the
wallet-connect state. `img-src` allows any `https:` host, which gives such a
script a way to send data out that `connect-src` does not bound. What limits
the damage: the web app holds no keys, React escapes rendered text, and a
wallet still prompts for every signature. The fix is a nonce or hash pipeline.
It is not built yet.

**The phone's keystore entry is not bound to biometrics.** The phrase is stored
with `requireAuthentication: false` and the library's default accessibility
class. The app asks for the passcode or biometrics in its own code before Send
and phrase reveal, but the keystore itself does not demand it. With the library
default the entry can also be included in an encrypted device backup. This has
not been tested on a device.

**Stackr Link trusts the first wallet that answers.** The web side shows a QR
code and accepts the first `hello` on the channel as the wallet's key. There is
no confirmation code on both screens. Traffic is end-to-end encrypted against a
relay that only watches. A party that knows the channel id and answers first,
the relay operator included, could pair with the web tab, announce its own
addresses and receive sign requests. It could not sign with your keys. The
phone labels every paired request as unverified.

**Bitcoin message signing has a non-standard mode.** `btc_signMessage` returns
a bare BIP-340 Schnorr signature over `sha256(message)`. Taproot transaction
hashes are tagged, so this is not known to be exploitable, but BIP-322 is the
standard and is what `signMessage` uses.

**Ethereum and Solana accounts in a Privy build.** A mobile build with Privy
switched on holds those two chains in Privy embedded wallets tied to an email
login. Their security is Privy's. The default build has no Privy.

**Local mobile development uses the production projects.** Only one Privy app
and one Supabase project exist, as `apps/mobile/.env.development` notes.

## Secrets and provider keys

No provider key reaches the browser. Keyed upstreams are read in server route
handlers under `apps/web/src/app/api/` from variables with no `NEXT_PUBLIC_`
prefix. The RPC proxies allow read-only methods only, cap body and batch size,
and rate-limit per client.

The Supabase key committed in the `.env.production` files is the publishable
key. It is public by design and row-level security is what guards the data. The
service-role key and the VAPID private key are Worker secrets and sit behind no
endpoint.
