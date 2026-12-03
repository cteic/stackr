'use client';

import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAtomValue } from 'jotai';
import { announce, examples, type OwnedAddress } from '@stackr/features/explain';
import {
  Badge,
  Button,
  Callout,
  Card,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
} from '@stackr/ui';
import { Header } from '@/components/header';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import {
  NETWORKS,
  isNetwork,
  runExplain,
  unixSeconds,
  type ExplainOutcome,
  type Network,
} from '@/lib/explain/explain-call';
import { ownedBitcoinAddresses } from '@/lib/explain/owned-addresses';
import { useExplainDecoder, type DecoderState } from '@/lib/explain/use-explain-decoder';
import { ExplainResult } from './explain-result';

const TEXTAREA_CLASS =
  'flex min-h-28 w-full resize-y border border-input bg-background px-3 py-2 font-mono text-sm break-all ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';

function DecoderStatus({ state }: { state: DecoderState }) {
  if (state.status === 'loading') {
    return (
      <Card className="flex flex-col gap-3 p-4" data-testid="explain-loading">
        <div className="flex items-center gap-3">
          <Spinner size="sm" aria-label="Loading the decoder" />
          <span className="text-sm text-foreground">Loading the decoder</span>
        </div>
        <p className="text-xs text-muted-foreground">
          About 2.5 MB, downloaded once and compiled in your browser.
        </p>
        <Skeleton width="100%" height={12} />
        <Skeleton width="60%" height={12} />
      </Card>
    );
  }
  if (state.status === 'unavailable') {
    return (
      <Callout variant="info" role="status" data-testid="explain-unavailable">
        <p className="font-semibold">The decoder is not available on this site yet.</p>
        <p className="mt-1 text-sm">
          Explain runs a WebAssembly decoder in your browser, and this build does not include it.
          Nothing you paste here is sent anywhere.
        </p>
      </Callout>
    );
  }
  if (state.status === 'failed') {
    return (
      <Callout variant="error" data-testid="explain-failed">
        <p className="font-semibold">The decoder failed to start.</p>
        <p className="mt-1 text-sm">Reload the page to try again.</p>
        <code className="mt-2 block break-words font-mono text-xs">{state.detail}</code>
      </Callout>
    );
  }
  return null;
}

function ErrorDetails({ outcome }: { outcome: Extract<ExplainOutcome, { status: 'error' }> }) {
  return (
    <Callout variant="error" data-testid="explain-error">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold">{outcome.title}</p>
        <Badge variant="error" className="font-mono">
          {outcome.code}
        </Badge>
      </div>
      <p className="mt-1 text-sm">{outcome.help}</p>
      {outcome.detail !== '' && (
        <p className="mt-2 text-xs">
          Decoder said: <code className="break-words font-mono">{outcome.detail}</code>
        </p>
      )}
    </Callout>
  );
}

export interface ExplainBoxViewProps {
  decoder: DecoderState;
  /** The user's own Bitcoin addresses, to mark outputs that pay them. */
  owned: readonly OwnedAddress[];
  /** The caller's clock in milliseconds. The decoder never reads one itself. */
  now: () => number;
}

/** The explain box with its decoder and clock passed in, so tests can drive every state. */
export function ExplainBoxView({ decoder, owned, now }: ExplainBoxViewProps) {
  const inputId = useId();
  const hintId = useId();
  const [input, setInput] = useState('');
  const [network, setNetwork] = useState<Network>('mainnet');
  const [outcome, setOutcome] = useState<ExplainOutcome | undefined>(undefined);
  const ready = decoder.status === 'ready';

  function explain(value: string, nextNetwork: Network) {
    if (decoder.status !== 'ready') return;
    setOutcome(
      runExplain(decoder.decoder.module, {
        input: value,
        network: nextNetwork,
        nowUnix: unixSeconds(now()),
        owned,
      }),
    );
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    explain(input, network);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      explain(input, network);
    }
  }

  function onNetworkChange(value: string) {
    if (!isNetwork(value)) return;
    setNetwork(value);
    if (outcome !== undefined) explain(input, value);
  }

  function tryExample(value: string) {
    setInput(value);
    explain(value, network);
  }

  const announcement =
    outcome === undefined
      ? ''
      : outcome.status === 'ok'
        ? announce(outcome.view)
        : `${outcome.title}. ${outcome.help}`;

  return (
    <div className="flex flex-col gap-5">
      <DecoderStatus state={decoder} />

      <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-label="Explain">
        <label htmlFor={inputId} className="text-sm font-medium text-muted-foreground">
          Lightning invoice or raw transaction hex
        </label>
        <textarea
          id={inputId}
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={hintId}
          placeholder="lnbc... or 0200000001..."
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          className={TEXTAREA_CLASS}
        />
        <p id={hintId} className="text-xs text-muted-foreground">
          Enter explains, Shift+Enter adds a line. Decoded in your browser: nothing is sent, signed
          or stored.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <span id={`${inputId}-network`} className="text-xs text-muted-foreground">
              Address format for outputs
            </span>
            <Select value={network} onValueChange={onNetworkChange}>
              <SelectTrigger
                className="h-10 w-40 gap-2 text-sm"
                aria-labelledby={`${inputId}-network`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NETWORKS.map(option => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button type="submit" disabled={!ready} className="h-10">
            Explain
          </Button>
        </div>
      </form>

      <p role="status" aria-live="polite" className="sr-only" data-testid="explain-announcer">
        {announcement}
      </p>

      {outcome?.status === 'ok' && <ExplainResult view={outcome.view} />}
      {outcome?.status === 'error' && <ErrorDetails outcome={outcome} />}

      <section className="flex flex-col gap-2" aria-labelledby={`${inputId}-examples`}>
        <h2
          id={`${inputId}-examples`}
          className="text-xs uppercase tracking-widest text-muted-foreground"
        >
          Try a specification test vector
        </h2>
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {examples.map(example => (
            <li key={example.id}>
              <button
                type="button"
                disabled={!ready}
                onClick={() => tryExample(example.value)}
                className="flex w-full flex-col items-start gap-0.5 border border-border bg-card p-3 text-left transition-colors hover:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="flex items-center gap-2 text-sm text-foreground">
                  <Badge variant={example.kind === 'Invalid' ? 'error' : 'default'}>
                    {example.kind}
                  </Badge>
                  {example.label}
                </span>
                <span className="text-xs text-muted-foreground">{example.source}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** /labs/explain: paste an invoice or a transaction, read what it is. */
export function ExplainBox() {
  const decoder = useExplainDecoder();
  const wallets = useAtomValue(walletsAtom);
  const connected = useAtomValue(connectedAddressesAtom);
  const owned = ownedBitcoinAddresses(wallets, connected);

  return (
    <>
      <Header />
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-5 px-4 py-6 md:px-5 md:py-7">
        <div>
          <h1 className="text-2xl font-bold">Explain</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Paste a Lightning invoice or a raw Bitcoin transaction and read what it is in one plain
            sentence. Read-only: Stackr decodes it on this device and never signs or sends anything.
          </p>
        </div>
        <ExplainBoxView decoder={decoder} owned={owned} now={() => Date.now()} />
      </main>
    </>
  );
}
