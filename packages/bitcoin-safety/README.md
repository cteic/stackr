# @stackr/bitcoin-safety (vendored)

A copy of two modules of `@cteic/bitcoin-safety` 0.1.0, kept here until that
package is on npm:

- `text-hygiene`: finds hidden characters, look-alike letters and links in
  untrusted text, and splits it into plain runs and `[U+XXXX]` markers.
- `look-alike`: tells when a Bitcoin address imitates another, compared per
  address type, and which characters differ.

Neither module has a dependency, so no elliptic-curve code comes with them.

- Source: `packages/bitcoin-safety/src` at commit `a7ae03c`, version 0.1.0.
- Licence: MIT, in `LICENSE`.
- Copied unchanged apart from formatting and dropped comments: `text-hygiene.ts`, `look-alike.ts`
  and their unit tests. The property tests stay upstream: they need
  `fast-check`, which Stackr does not use.
- Changed: `text-hygiene.ts` gives a word with no letters, such as `123`, no
  script, so a number is not flagged as a look-alike word.

`@stackr/features/safety` wraps these behind `TextSafety` and
`AddressLookAlike`, and imports them as `@cteic/bitcoin-safety/*` through a
workspace alias, so moving to the published package changes no import.

When the package lands on npm, remove this copy in this order:

1. In `packages/features/package.json`, change the value of
   `@cteic/bitcoin-safety` to the published version range. Keep the key, so
   the imports stay the same.
2. Run `pnpm install` to update the lockfile.
3. Delete this folder.
