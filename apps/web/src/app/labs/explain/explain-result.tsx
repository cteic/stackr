'use client';

import type { ExplainView, FactView, IdentifierView } from '@stackr/features/explain';
import { AddressDisplayer, Badge, Callout, Card, CopyButton } from '@stackr/ui';
import type { ReactNode } from 'react';

import { SafeTextView } from './safe-text';
import { InputsTable, OutputsTable } from './transaction-tables';

const LABEL_CLASS = 'text-xs uppercase tracking-widest text-muted-foreground';

function Facts({ facts }: { facts: readonly FactView[] }) {
  return (
    <dl className="grid grid-cols-1 gap-px overflow-hidden border border-border bg-border sm:grid-cols-3">
      {facts.map((fact) => (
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
      {identifiers.map((identifier) => (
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

export function ExplainResult({ view }: ExplainResultProps) {
  const amount = view.kind === 'invoice' ? view.amount : view.total;

  return (
    <Card className="flex min-w-0 flex-col gap-5 p-4 md:p-5" data-testid="explain-result">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-1 text-sm font-semibold text-foreground">{view.heading}</h2>
        {view.badges.map((badge) => (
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
          )
        )}
      </p>

      {view.warnings.map((warning) => (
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
            {view.features.map((feature) => (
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
