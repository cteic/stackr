# @stackr/bitcoin-safety (vendored)

A copy of the `look-alike` module of `@cteic/bitcoin-safety` 0.1.0, kept here
until that package is on npm. It tells when a Bitcoin address imitates
another, compared per address type, and which characters differ. It has no
dependency, so no elliptic-curve code comes with it.

- Source: `packages/bitcoin-safety/src` at commit `a7ae03c`, version 0.1.0.
- Licence: MIT, in `LICENSE`.
- Copied unchanged apart from formatting and dropped comments: `look-alike.ts` and its unit test.

`@stackr/features/safety` wraps it behind `AddressLookAlike`, and imports it as `@cteic/bitcoin-safety/*` through a
workspace alias, so moving to the published package changes no import.

When the package lands on npm, remove this copy in this order:

1. In `packages/features/package.json`, change the value of
   `@cteic/bitcoin-safety` to the published version range. Keep the key, so
   the imports stay the same.
2. Run `pnpm install` to update the lockfile.
3. Delete this folder.
