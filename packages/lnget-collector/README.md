# Local lnget payment collector

Read-only tracking of L402 test-payment events from an existing lnget SQLite database. This package runs in Node, outside the web bundle. It does not read wallet credentials or make payments.

## Run

Use Node 22.13+ and the workspace's pinned package manager. Tested on Node 22.15.0 and 24.16.0. The built-in SQLite API is experimental on the Node 22 line.

```sh
pnpm payments:track --db /absolute/path/to/test/events.db --network regtest
```

Open `http://127.0.0.1:18760/labs/payments` and choose **Connect local lnget**. New database events appear automatically every two seconds. Use `--port 18762` if the default port is busy. `signet` is also accepted; `mainnet` is rejected.

The database must already exist and have lnget's `events` table, including the `scheme` column. Configure lnget event logging and make a test request first. Use a disposable test wallet and keep its invoice/fee limits enabled. This command never starts lnget or sends payments itself.

The network is an operator assertion: lnget's database does not record it. Select the database belonging to the configured test network. No databases are discovered automatically.

## Data boundary

The launcher binds the viewer and collector to `127.0.0.1`. It creates a random collector capability in memory and passes it only to the viewer's server process. The browser calls a same-origin route; it never receives the capability or a filesystem path. The route is disabled outside explicitly enabled development mode and checks the actual browser Host against the launcher's local origin, including when Next rewrites its internal URL.

The collector opens the database with `readOnly: true`, disables extension loading, and sets a connection-local busy timeout. Its fixed SELECT projects only the required fields. Full URLs are reduced to HTTP origins, removing credentials, paths and queries. Error messages, preimages, invoices, authorisation headers and unknown fields are never exported. No response is cached. Imported records and snapshots are validated again before reaching the browser.

Agent and model labels come from a paired, private `events.db.stackr-attribution.jsonl` journal written by the optional local payment runner. Each claim must match the network, event ID and payment hash exactly. Missing, invalid or disputed claims stay unknown; payment amounts are preserved. These are runner-reported labels, not cryptographic proof of model execution. No signing or payment API is exposed. Source origins and payment hashes may still identify activity; the local view is not a public sharing format.

## Accounting

- Successful payments become settled records, even if the final HTTP response failed.
- Failed/pending payment attempts remain uncertain and are excluded from settled spend. A failure can require later reconciliation with the node.
- Only 2xx delivery is marked successful; 4xx/5xx is failed. Missing HTTP metadata and redirects remain pending.
- Amounts and fees preserve lnget's whole-satoshi precision, using integer strings. Conversion to millisatoshis does not add finer source precision.
- Snapshots replace previous snapshots. Pending/enriched rows update in place rather than accumulating duplicates.
- The latest 1,000 events are read in ID order. Totals cover that window, not lifetime spend. Truncation and omitted unsupported rows are visible.
- Cached access and budget refusals are not logged as payment events by lnget. Their absence is not evidence that no requests happened. HTTP outcome belongs to the request that paid; a later successful cached retry does not update that event. A failed delivery therefore does not establish that the overall agent task failed.

The collector reads lnget's reported payment status. It does not independently verify every payment with a Lightning node. Independent node reconciliation and broader request logging remain separate work. The collector cannot import the payment controller; an ESLint rule enforces that boundary.

## Checks

Run this package's `test`, `lint`, `typecheck` and `build` scripts through the workspace package manager. Tests use actual SQLite databases and loopback HTTP listeners, covering new rows, HTTP enrichment, integer precision, sanitisation, uncertain payments, authentication and invalid input.

References: [lnget event schema](https://github.com/lightninglabs/lnget/blob/c855f418fc6eb872921f09f85b56d185af0e197e/events/types.go), [Node SQLite](https://nodejs.org/download/release/v22.23.0/docs/api/sqlite.html).
