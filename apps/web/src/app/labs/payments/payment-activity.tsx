'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  parsePaymentRecords,
  summarizePaymentRecords,
  type PaymentRecord,
  type PaymentActivitySummary,
} from '@stackr/payment-activity';
import { exampleRecords } from './example-records';
import { useLngetTracking } from './use-lnget-tracking';

interface ActivityView {
  records: PaymentRecord[];
  summary: PaymentActivitySummary;
  example: boolean;
}

const buttonClass =
  'border border-border px-4 py-2 text-sm hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring';

function formatSats(msat: string): string {
  const amount = BigInt(msat);
  const fraction = (amount % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${amount / 1000n}${fraction ? `.${fraction}` : ''} ${amount === 1000n ? 'sat' : 'sats'}`;
}

export function PaymentActivity() {
  const [importedView, setView] = useState<ActivityView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const revision = useRef(0);
  const tracking = useLngetTracking();
  const liveSource = tracking.enabled && tracking.snapshot !== null;
  const view =
    liveSource && tracking.snapshot
      ? {
          records: tracking.snapshot.records,
          summary: summarizePaymentRecords(tracking.snapshot.records),
          example: false,
        }
      : importedView;
  let sourceLabel = 'Imported records · ' + (view?.summary.network ?? 'empty export');
  if (view?.example) sourceLabel = 'Example records · regtest · no real payments';
  if (liveSource && tracking.snapshot)
    sourceLabel = 'lnget payments · ' + tracking.snapshot.network + ' · test funds';

  let connectionLabel = 'Connecting to local lnget';
  if (tracking.snapshot) connectionLabel = 'Watching local lnget payments';
  if (tracking.error) connectionLabel = 'Reconnecting to local lnget';

  function connect(): void {
    revision.current += 1;
    setView(null);
    setError(null);
    setLoading(false);
    tracking.start();
  }

  function loadExample(): void {
    tracking.stop();
    revision.current += 1;
    setLoading(false);
    setError(null);
    setView({
      records: exampleRecords,
      summary: summarizePaymentRecords(exampleRecords),
      example: true,
    });
  }

  function clear(): void {
    tracking.stop();
    revision.current += 1;
    setView(null);
    setError(null);
    setLoading(false);
  }

  async function loadFile(file: File | undefined): Promise<void> {
    if (!file) return;
    tracking.stop();
    const current = ++revision.current;
    setError(null);
    setView(null);
    setLoading(true);
    try {
      if (file.size > 2_000_000) throw new Error('File is too large. Import a file under 2 MB.');
      const records = parsePaymentRecords(await file.text());
      if (current !== revision.current) return;
      setView({ records, summary: summarizePaymentRecords(records), example: false });
    } catch (reason) {
      if (current === revision.current)
        setError(
          reason instanceof Error
            ? reason.message
            : 'Could not read the file. Try a JSON payment export.',
        );
    } finally {
      if (current === revision.current) setLoading(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-5xl space-y-8 px-4 py-10 sm:px-8">
      <Link href="/" className="text-sm underline underline-offset-4">
        Back to Stackr
      </Link>
      <header className="max-w-3xl space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Agent payment activity
        </h1>
        <p className="text-foreground/75">
          See what was paid, what was delivered, and where a request failed.
        </p>
        <p className="text-sm text-foreground/75">
          Connect local lnget test payments or import records from your payment tools. A Bitcoin
          address alone cannot show Lightning spend or identify a model.
        </p>
      </header>
      <section
        aria-label="Payment record controls"
        className="space-y-4 border-y border-border py-5"
      >
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            className={buttonClass}
            onClick={connect}
            disabled={tracking.enabled}
          >
            Connect local lnget
          </button>
          {tracking.enabled && (
            <button type="button" className={buttonClass} onClick={() => tracking.stop()}>
              Disconnect lnget
            </button>
          )}
          <button type="button" className={buttonClass} onClick={loadExample}>
            Load example records
          </button>
          <label className="flex flex-wrap items-center gap-3 text-sm">
            Import payment records
            <input
              type="file"
              accept=".json,application/json"
              className="max-w-full text-sm file:mr-3 file:border file:border-border file:bg-background file:px-3 file:py-2 file:text-foreground"
              onChange={event => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                void loadFile(file);
              }}
            />
          </label>
          <button type="button" className={buttonClass} onClick={clear}>
            Clear records
          </button>
        </div>
        <p className="text-sm text-foreground/75">
          Records stay in this page’s memory and disappear on reload. This view does not upload
          them. Local tracking reads the selected test-payment database. Use a normalised export
          without keys, preimages, invoices or authorisation headers.
        </p>
      </section>
      {tracking.enabled && (
        <section aria-label="lnget connection" className="space-y-2 text-sm">
          <p role="status">{connectionLabel}</p>
          {tracking.snapshot && (
            <p className="text-foreground/75">
              Last read:{' '}
              <time dateTime={tracking.snapshot.observedAt}>{tracking.snapshot.observedAt}</time>.
              Updates every two seconds.
            </p>
          )}
          {tracking.error && (
            <p role="alert" aria-label="lnget connection error">
              {tracking.error}
            </p>
          )}
        </section>
      )}
      {loading && <p role="status">Reading file…</p>}
      {error && (
        <p
          role="alert"
          aria-label="Payment import error"
          className="border-l-4 border-destructive pl-4"
        >
          {error}
        </p>
      )}
      {!view && !loading && !error && !tracking.enabled && (
        <p className="text-foreground/75">
          Connect the local tracker, load an example, or import your own payment records.
        </p>
      )}
      {view && (
        <>
          <div role="status" className="border-l-4 border-chain-btc pl-4 text-sm">
            <p className="font-semibold">{sourceLabel}</p>
            <p className="mt-1 text-foreground/75">
              {liveSource
                ? 'Read from lnget, without independent node verification. Agent and model labels come from the payment runner; unmatched payments remain unknown.'
                : 'Imported claims, not independently verified settlement. Model labels come from the payment tool.'}
            </p>
          </div>
          <section aria-label="Payment summary">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
              <div>
                <dt className="text-sm text-foreground/75">Reported spend</dt>
                <dd className="mt-1 text-xl font-semibold">{formatSats(view.summary.spentMsat)}</dd>
                <dd className="text-xs text-foreground/75">
                  Includes {formatSats(view.summary.feesMsat)} in fees
                </dd>
              </div>
              <div>
                <dt className="text-sm text-foreground/75">
                  {liveSource ? 'Settled / payment events' : 'Payments / requests'}
                </dt>
                <dd className="mt-1 text-xl">
                  {view.summary.payments} / {view.summary.requests}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-foreground/75">Paid but failed</dt>
                <dd className="mt-1 text-xl">{view.summary.paidButFailed}</dd>
              </div>
              <div>
                <dt className="text-sm text-foreground/75">Settlement unknown</dt>
                <dd className="mt-1 text-xl">{view.summary.unknownPayments}</dd>
              </div>
            </dl>
            <p className="mt-5 text-sm text-foreground/75">
              {liveSource ? (
                'lnget does not log cached access or budget refusals. Uncertain payments are excluded from reported spend.'
              ) : (
                <>
                  {view.summary.cached} cached requests · {view.summary.refused} refused requests.
                  Uncertain payments are excluded from reported spend.
                </>
              )}
              {liveSource && tracking.snapshot && (
                <>
                  {' '}
                  Only the latest 1,000 payment events are read. {tracking.snapshot.omitted}{' '}
                  unsupported records omitted.
                  {tracking.snapshot.truncated && ' Earlier events are outside this window.'}
                </>
              )}
            </p>
          </section>
          <section aria-labelledby="model-spend-heading" className="space-y-3">
            <h2 id="model-spend-heading" className="text-xl font-semibold">
              Spend by model
            </h2>
            {view.summary.byModel.length === 0 && (
              <p className="text-sm text-foreground/75">No settled payments in this export.</p>
            )}
            {view.summary.byModel.map(group => (
              <div
                key={group.model ?? ''}
                className="flex flex-wrap justify-between gap-3 border-b border-border py-3"
              >
                <span className="break-all">{group.model ?? 'Unknown model'}</span>
                <span>
                  {formatSats(group.spentMsat)}{' '}
                  <span className="text-sm text-foreground/75">
                    ({group.payments} {group.payments === 1 ? 'payment' : 'payments'})
                  </span>
                </span>
              </div>
            ))}
          </section>
          <section aria-labelledby="agent-spend-heading" className="space-y-3">
            <h2 id="agent-spend-heading" className="text-xl font-semibold">
              Spend by agent
            </h2>
            {view.summary.byAgent.map(group => (
              <div
                key={group.agentId ?? ''}
                className="flex flex-wrap justify-between gap-3 border-b border-border py-3"
              >
                <span className="break-all">{group.agentId ?? 'Unknown agent'}</span>
                <span>{formatSats(group.spentMsat)}</span>
              </div>
            ))}
          </section>
          <section aria-labelledby="requests-heading" className="space-y-3">
            <h2 id="requests-heading" className="text-xl font-semibold">
              {liveSource ? 'Payment events' : 'Requests'}
            </h2>
            <div className="overflow-x-auto">
              <table className="block w-full text-left text-sm sm:table">
                <caption className="sr-only">
                  Payment and delivery outcomes for each request
                </caption>
                <thead className="hidden border-b border-border text-foreground/75 sm:table-header-group">
                  <tr>
                    <th className="p-3 pl-0 font-normal">Service / model</th>
                    <th className="p-3 font-normal">Payment</th>
                    <th className="p-3 font-normal">Delivery</th>
                    <th className="p-3 text-right font-normal">Amount + fee</th>
                  </tr>
                </thead>
                <tbody className="block sm:table-row-group">
                  {Array.from(new Map(view.records.map(record => [record.id, record])).values())
                    .slice(0, 100)
                    .map(record => (
                      <tr
                        key={record.id}
                        className="grid grid-cols-3 gap-x-3 border-b border-border py-3 align-top sm:table-row sm:py-0"
                      >
                        <td className="col-span-3 break-all py-3 sm:max-w-64 sm:py-4 sm:pr-3">
                          <span>{record.serviceOrigin}</span>
                          <span className="mt-1 block text-foreground/75">
                            {record.model ?? 'Unknown model'}
                          </span>
                          {record.agentId && (
                            <span className="mt-1 block text-xs text-foreground/75">
                              Agent: {record.agentId}
                            </span>
                          )}
                          <span className="mt-1 block text-xs text-foreground/75">{record.id}</span>
                          <time
                            dateTime={record.occurredAt}
                            className="block text-xs text-foreground/75"
                          >
                            {record.occurredAt}
                          </time>
                        </td>
                        <td className="py-3 sm:p-3">
                          <span className="block text-xs text-foreground/75 sm:hidden">
                            Payment
                          </span>
                          {record.cacheHit ? 'Cached access' : record.paymentStatus}
                        </td>
                        <td className="py-3 sm:p-3">
                          <span className="block text-xs text-foreground/75 sm:hidden">
                            Delivery
                          </span>
                          <span>{record.requestStatus}</span>
                        </td>
                        <td className="py-3 text-right sm:whitespace-nowrap sm:p-3">
                          <span className="block text-xs text-foreground/75 sm:hidden">
                            Amount + fee
                          </span>
                          {record.paymentStatus === 'settled'
                            ? formatSats(
                                (BigInt(record.amountMsat) + BigInt(record.feeMsat)).toString(),
                              )
                            : '—'}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            {view.summary.requests > 100 && (
              <p className="text-sm text-foreground/75">
                Showing the first 100 requests. Totals include all records.
              </p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
