'use client';

import type { ReactNode } from 'react';
import type {
  ExplainView,
  FactView,
  IdentifierView,
  InputRowView,
  OutputRowView,
} from '@stackr/features/explain';
import { AddressDisplayer, Badge, Callout, Card, CopyButton } from '@stackr/ui';
import { AddressDiff, SafeTextView } from './safe-text';

/** Shortens a long hash or address for a table cell. The copy button carries the full value. */
export function truncateMiddle(value: string, head = 8, tail = 6): string {
  return value.length > head + tail + 1 ? `${value.slice(0, head)}…${value.slice(-tail)}` : value;
}

const LABEL_CLASS = 'text-xs uppercase tracking-widest text-muted-foreground';
const CELL = 'px-3 py-2 align-top';
const HEAD_CELL = `${CELL} text-left text-xs font-medium uppercase tracking-widest text-muted-foreground`;

function Facts({ facts }: { facts: readonly FactView[] }) {
  return (
    <dl className="grid grid-cols-1 gap-px overflow-hidden border border-border bg-border sm:grid-cols-3">
      {facts.map(fact => (
        <div key={fact.label} className="min-w-0 bg-card p-3">
          <dt className={LABEL_CLASS}>{fact.label}</dt>
          <dd className="mt-1 break-words font-mono text-sm text-foreground">
            {fact.safe === undefined ? fact.value : <SafeTextView safe={fact.safe} />}
          </dd>
          {fact.detail !== undefined && (
            <dd className="mt-0.5 text-xs text-muted-foreground">{fact.detail}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}

function Identifiers({ identifiers }: { identifiers: readonly IdentifierView[] }) {
  return (
    <dl className="flex flex-col gap-3">
      {identifiers.map(identifier => (
        <div key={identifier.label} className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <dt className={LABEL_CLASS}>{identifier.label}</dt>
            <CopyButton
              text={identifier.value}
              label="Copy"
              aria-label={`Copy ${identifier.label}`}
            />
          </div>
          <dd className="mt-1 min-w-0 break-all">
            <AddressDisplayer address={identifier.value} className="text-xs" />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Destination({ row }: { row: OutputRowView }) {
  if (row.lookAlike !== undefined) {
    return (
      <div className="flex flex-col gap-1">
        <AddressDiff address={row.destination} differing={row.lookAlike.differing} />
        <span className="text-xs text-muted-foreground">
          Yours:{' '}
          <AddressDiff address={row.lookAlike.ownedAddress} differing={row.lookAlike.differing} />
        </span>
      </div>
    );
  }
  return (
    <span className="font-mono" title={row.destination}>
      {truncateMiddle(row.destination)}
    </span>
  );
}

function OutputsTable({ outputs }: { outputs: readonly OutputRowView[] }) {
  return (
    <div
      className="overflow-x-auto border border-border"
      tabIndex={0}
      aria-label="Outputs, scrolls sideways"
    >
      <table className="w-full min-w-[34rem] text-sm">
        <caption className="sr-only">Transaction outputs</caption>
        <thead className="border-b border-border bg-muted">
          <tr>
            <th scope="col" className={HEAD_CELL}>
              #
            </th>
            <th scope="col" className={`${HEAD_CELL} text-right`}>
              Amount
            </th>
            <th scope="col" className={HEAD_CELL}>
              Pays to
            </th>
            <th scope="col" className={HEAD_CELL}>
              Type
            </th>
          </tr>
        </thead>
        <tbody>
          {outputs.map(row => (
            <tr key={row.index} className="border-b border-border last:border-b-0">
              <td className={`${CELL} font-mono text-muted-foreground`}>{row.index}</td>
              <td className={`${CELL} text-right font-mono`}>
                <div>{row.amount.sats}</div>
                <div className="text-xs text-muted-foreground">{row.amount.btc}</div>
              </td>
              <td className={CELL}>
                <div className="flex flex-wrap items-center gap-2">
                  <Destination row={row} />
                  <CopyButton text={row.destination} label="Copy" aria-label={row.copyName} />
                  {row.owner !== undefined && <Badge variant="success">Yours: {row.owner}</Badge>}
                  {row.lookAlike !== undefined && (
                    <Badge variant="error">Look-alike of {row.lookAlike.label}</Badge>
                  )}
                </div>
                {row.message !== undefined && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Message: <SafeTextView safe={row.message} className="text-foreground" />
                  </p>
                )}
              </td>
              <td className={`${CELL} text-muted-foreground`}>{row.scriptType}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function InputsTable({ inputs }: { inputs: readonly InputRowView[] }) {
  return (
    <div
      className="overflow-x-auto border border-border"
      tabIndex={0}
      aria-label="Inputs, scrolls sideways"
    >
      <table className="w-full min-w-[34rem] text-sm">
        <caption className="sr-only">Transaction inputs</caption>
        <thead className="border-b border-border bg-muted">
          <tr>
            <th scope="col" className={HEAD_CELL}>
              #
            </th>
            <th scope="col" className={HEAD_CELL}>
              Spends
            </th>
            <th scope="col" className={HEAD_CELL}>
              Sequence
            </th>
            <th scope="col" className={HEAD_CELL}>
              Notes
            </th>
          </tr>
        </thead>
        <tbody>
          {inputs.map(row => (
            <tr key={row.index} className="border-b border-border last:border-b-0">
              <td className={`${CELL} font-mono text-muted-foreground`}>{row.index}</td>
              <td className={CELL}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono" title={row.outpoint}>
                    {truncateMiddle(row.outpoint, 10, 8)}
                  </span>
                  <CopyButton
                    text={row.outpoint}
                    label="Copy"
                    aria-label={`Copy outpoint of input ${row.index}`}
                  />
                </div>
              </td>
              <td className={`${CELL} font-mono`}>{row.sequence}</td>
              <td className={`${CELL} text-muted-foreground`}>{row.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className={LABEL_CLASS}>{title}</h3>
      {children}
    </section>
  );
}

export interface ExplainResultProps {
  view: ExplainView;
}

/** A decoded invoice or transaction: the sentence first, warnings next, then the facts behind it. */
export function ExplainResult({ view }: ExplainResultProps) {
  const amount = view.kind === 'invoice' ? view.amount : view.total;

  return (
    <Card className="flex min-w-0 flex-col gap-5 p-4 md:p-5" data-testid="explain-result">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-1 text-sm font-semibold text-foreground">{view.heading}</h2>
        {view.badges.map(badge => (
          <Badge key={badge.label} variant={badge.tone}>
            {badge.label}
          </Badge>
        ))}
      </div>

      <p
        className="break-words font-mono text-lg leading-snug text-foreground md:text-2xl"
        data-testid="explain-headline"
      >
        {view.headline.map((part, index) =>
          part.kind === 'text' ? (
            <span key={index}>{part.text}</span>
          ) : (
            <SafeTextView key={index} safe={part.safe} />
          ),
        )}
      </p>

      {view.warnings.map(warning => (
        <Callout key={warning.id} variant="warning" data-testid="explain-warning">
          <p className="font-semibold">{warning.title}</p>
          <p className="mt-1 text-sm">{warning.body}</p>
        </Callout>
      ))}

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-l-2 border-primary pl-3">
        <span className={LABEL_CLASS}>{view.kind === 'invoice' ? 'Amount' : 'Total out'}</span>
        {amount === undefined ? (
          <span className="font-mono text-xl text-foreground">Any amount (payer chooses)</span>
        ) : (
          <>
            <span className="font-mono text-xl font-bold text-foreground">{amount.sats}</span>
            <span className="font-mono text-sm text-muted-foreground">{amount.btc}</span>
          </>
        )}
      </div>

      <Facts facts={view.facts} />

      {view.kind === 'transaction' && (
        <>
          <Section title={`Outputs (${view.outputs.length})`}>
            <OutputsTable outputs={view.outputs} />
          </Section>
          <Section title={`Inputs (${view.inputs.length})`}>
            <InputsTable inputs={view.inputs} />
          </Section>
        </>
      )}

      <Section title="Identifiers">
        <Identifiers identifiers={view.identifiers} />
      </Section>

      {view.kind === 'invoice' && view.features.length > 0 && (
        <Section title="Features">
          <ul className="flex flex-col gap-1 font-mono text-xs text-muted-foreground">
            {view.features.map(feature => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </Section>
      )}

      <details className="border border-border">
        <summary className="cursor-pointer px-3 py-2 text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Raw JSON
        </summary>
        <pre className="max-h-96 overflow-auto border-t border-border bg-muted p-3 font-mono text-xs text-foreground">
          {view.raw}
        </pre>
      </details>
    </Card>
  );
}
