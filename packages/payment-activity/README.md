# Payment activity

A read-only domain package for importing payment-tool receipts and summarising spend. It has no production dependencies, network access, wallet keys or signing methods. The web preview at `/labs/payments` imports this format locally. A local, read-only lnget collector can also stream test-payment snapshots into that preview.

## Records

`parsePaymentRecords(json)` accepts an array of at most 10,000 records, limited to 2,000,000 characters. Each record contains exactly these fields:

```json
{
  "id": "request-1",
  "occurredAt": "2026-12-02T18:00:00Z",
  "network": "regtest",
  "serviceOrigin": "https://api.example.com",
  "agentId": "research-agent",
  "model": null,
  "paymentHash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "amountMsat": "100000",
  "feeMsat": "1000",
  "paymentStatus": "settled",
  "requestStatus": "failed",
  "cacheHit": false
}
```

Amounts are integer millisatoshi strings to preserve precision. Origins exclude credentials, paths and query strings. Agent and model labels must come from the payer's instrumentation; missing attribution stays `null`. A Bitcoin address cannot reveal the agent, model or off-chain spend.

The input is a normalised receipt format, not a raw wallet export. A collector must explicitly select these fields and discard secrets before exporting. Unknown fields, including preimages and authorisation headers, are rejected. Free-text labels and payment hashes can still contain identifying information: users must review exports before sharing them.

## Summaries

`summarizePaymentRecords(records)` revalidates input and returns the network, request counts, confirmed payments, total spend including fees, fees, refused requests, cached access, uncertain payments, paid requests that failed, and spend grouped by model and agent.

- A settled payment counts even if resource delivery failed.
- Cached access and refusals do not claim a new payment.
- Uncertain payments are counted separately and excluded from confirmed spend.
- Identical request IDs and repeated payment hashes are deduplicated. Conflicting records are rejected; disputed model or agent attribution becomes unknown.
- Mixed networks are rejected. Summarise mainnet and test networks independently.
- These are imported claims. Parsing validates their structure and consistency, not their authenticity or settlement with a node. Spend is not a wallet balance.

Each request ID identifies an immutable recorded attempt. Updating its status requires replacing its original record before import; conflicting snapshots of the same request are rejected.

## Local tracking

The `@stackr/lnget-collector` package reads an explicitly selected test-payment database. Run `pnpm payments:track --db /absolute/path/to/test/events.db --network regtest`, then connect local lnget on the preview page. See [the collector guide](../lnget-collector/README.md) for its source coverage and local-only boundary.

The `./live` export validates versioned regtest/signet snapshots, with size and record limits, source timestamps, omission counts and network consistency. It remains free of platform and network dependencies.

The `./attribution` export validates the local runner journal and joins claims to settled receipts by network, event ID and payment hash. Ambiguous labels become unknown. Independent settlement reconciliation remains separate work. Cached access and budget refusals are absent from lnget's payment-event table and must not be inferred from it.

## Checks

Run this package's `lint`, `typecheck`, `test` and `build` scripts through the workspace package manager. Production import rules restrict this package to local modules and forbid browser/network globals.
