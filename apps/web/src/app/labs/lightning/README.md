# Lightning receipt viewer

Open `/labs/lightning` inside Stackr. Load the simulated examples or select a
version 1 receipt file. The view replaces its list on a valid import and keeps
it in this tab only. It does not store, send, reconcile or independently verify
receipts. No wallet, node, invoice, key or live payment is required.

```json
{
  "version": 1,
  "receipts": [
    {
      "id": "demo-btc-fee-report",
      "direction": "sent",
      "amountSats": 21,
      "feeSats": 0,
      "status": "paid-no-result",
      "timestamp": "2026-12-03T21:00:00.000Z",
      "description": "Bitcoin fee report",
      "simulated": true
    }
  ]
}
```

Files can contain up to 200 receipts and 128 KB. IDs must be unique within the
file. Use `sent` or `received`, integer sats, and a UTC ISO timestamp with
millisecond precision. Omit an unknown fee rather than writing zero. The optional
`simulated` field should be true for synthetic data. Statuses are `settled`,
`pending`, `unknown`, `failed` and `paid-no-result`; the last one means the
payment settled but the service did not return the result. Amounts on unconfirmed
payments are reported amounts, not a balance or proof that funds moved.

Only the documented fields are accepted. Do not put keys, preimages, invoices
or sensitive values in a receipt. This format is for human-readable receipt
imports, not a live node data feed.
