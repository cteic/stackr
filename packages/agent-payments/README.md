# Local regtest payment agent

A bounded local-model agent that requests an L402 quote through lnget and records the agent and model responsible for a new payment. It is separate from the read-only collector and web app.

## Run

Use Node 22.13+ and a running local Ollama server on `127.0.0.1:11434`, with a tool-capable model already installed. No models are downloaded. Build the package and its dependency first:

```sh
pnpm exec turbo run build --filter=@stackr/agent-payments...
pnpm --filter @stackr/agent-payments agent --plan /absolute/path/to/private-plan.json
```

The operator-owned plan contains exactly these fields. Replace the illustrative paths with private, absolute paths and keep the file outside the repository with mode `0600`:

```json
{
  "version": 1,
  "network": "regtest",
  "agentId": "quote-agent",
  "model": "installed-model:tag",
  "lngetBinary": "/absolute/path/to/lnget",
  "lndHost": "127.0.0.1:18410",
  "tlsCert": "/absolute/path/to/tls.cert",
  "macaroon": "/absolute/path/to/admin.macaroon",
  "eventsDb": "/absolute/path/to/events.db",
  "runtimeDirectory": "/absolute/path/to/private-runtime",
  "serviceUrl": "http://127.0.0.1:18430/api/cheap/quote"
}
```

An existing compatible lnget database, reachable regtest LND node and local L402 service are required. The runner verifies `lnget ln status` reports a connected regtest backend before every request. It rejects every other network. Keep the service, wallet and credentials disposable and local.

## Authority and attribution

The model receives one argument-free tool, `buy_quote`. The operator fixes the destination, agent identity, model, wallet and database. Each run permits at most two tool calls, each capped at 100 regtest sats plus 10 sats in fees: at most 220 test sats including fees. Redirects and inherited lnget/proxy overrides are disabled. The model receives no keys, filesystem tools or general payment interface.

The runner checks the actual provider response model before executing a tool, and records the installed model digest in its private run audit. A three-round tool loop asks for two quote fetches and a report. A model that declines the tool does not produce a payment receipt. Run audits contain observed tool outcomes as well as the model's answer; the answer is not accounting evidence.

Every request has a random nonce. A successful lnget event must match that exact request URL, method and scheme, with one matching row. Its event ID and payment hash are appended to a private paired attribution journal. The collector exports only validated agent/model labels, never full request URLs or wallet credentials. Attribution is runner-reported and is not cryptographic proof of which weights ran.

Cached access has no new lnget payment event and never transfers ownership of an earlier payment to a later model. Historical payments without instrumentation remain unknown. Unknown payment outcomes stop the run without automatic retries. If payment settles but attribution writing fails, the settled outcome remains in the audit and the agent stops for inspection. Do not retry a stopped run before checking its outcomes and database.

The cache is shared across runs with the same agent ID. A new agent ID starts with a separate cache. Configurations, cache, error-only lnget logs and per-run audits stay in the private runtime directory. The journal stores no invoices, preimages, prompts or wallet credentials. It must remain a private regular file, bounded to 2 MB; corrupt or conflicting attribution makes labels unknown without discarding financial events.

## Checks

Package tests use real SQLite fixtures and injected model/command responses. They cover exact correlation amid concurrent payments, cached access, identity mismatch, non-regtest refusal, argument injection, unknown outcomes and unsafe journal paths. Browser coverage verifies model and agent totals alongside unknown payments. Actual local-model and Lightning-node verification is a separate manual check.
