# Stackr D1 alert storage pilot

Use Cloudflare D1 for alert storage if it can preserve the current ownership and
delivery guarantees. This pilot runs only on Wrangler's local D1 runtime. The
existing Worker config, Supabase migrations and all deployed code are unchanged.
There are no live addresses, credentials, outbound push calls or remote bindings.

Run from the root after the normal frozen install:

```sh
WRANGLER_SEND_METRICS=false node --test apps/alerts/pilot-d1/pilot.test.mjs
```

The test exercises the D1 binding with synthetic wallets and subscriptions. It
checks ownership at the read and update boundaries, foreign-key isolation,
duplicate and threshold constraints, deletion, and concurrent writes to cooldown
state. The optimistic revision prevents stale **writes**; it cannot prevent two
sweeps from **sending** the same push. The adapter assumes an already verified
owner identity. It does not authenticate callers, validate real-chain addresses,
schedule work or send messages.

## Before moving live data

1. Decide whether to retain Supabase Auth or replace it. While using Supabase
   Auth, verify the upstream identity in the Worker and derive the owner ID
   server-side. Do not accept the owner ID from request data. D1 has no equivalent
   to Stackr's Postgres row-level access policies; verify identity, ownership and
   account deletion across every route before storing real data.
2. Port the remaining alert data (push registrations and delivery history) and
   the sweep scheduler. Preserve the existing fair scheduling work in #271 if
   it lands first. Test retries, overlapping runs, revoked push registrations and
   duplicate delivery against the actual Cloudflare staging runtime.
3. Prove an export/import and reconciliation from Supabase into a dedicated D1
   test database. Compare row counts, ownership, timestamps and sampled,
   redacted records. Run both implementations on equivalent inputs with D1
   delivery disabled. Confirm measured D1 usage fits the actual account's plan.
4. Switch only after a dress rehearsal of pausing old writers, applying the
   final delta, and starting one active sweep. Plan how to preserve new writes
   on rollback before cutover. Keep Supabase available during verification.
   Phone-to-web Realtime pairing stays independent, so moving these tables alone
   does not retire Supabase or guarantee a lower bill.

This pilot is not a production migration. Keep the fixture binding out of the
production Worker and do not deploy it.
