'use client';

import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useAtomValue } from 'jotai';
import { isNetwork, networks, type Network } from '@cteic/btc-hrt';
import { examples } from '@stackr/features/explain';
import type { OwnedAddress } from '@stackr/features/safety';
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
import { announceOutcome, runExplain, type ExplainOutcome } from '@/lib/explain/explain-call';
import { ownedBitcoinAddresses } from '@/lib/explain/owned-addresses';
import { useExplainDecoder, type DecoderState } from '@/lib/explain/use-explain-decoder';
import { connectedAddressesAtom, walletsAtom } from '@/lib/wallet-store';
import { ExplainResult } from './explain-result';

const TEXTAREA_CLASS =
  'flex min-h-28 w-full resize-y border border-input bg-background px-3 py-2 font-mono text-sm break-all ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

function DecoderStatus({ state }: { state: DecoderState }) {
  if (state.status === 'loading') {
    return (
      <Card className="flex flex-col gap-3 p-4" data-testid="explain-loading">
        <div className="flex items-center gap-3">
          <Spinner size="sm" aria-hidden />
          <span className="text-sm text-foreground">Loading the decoder</span>
        </div>
        <p className="text-xs text-muted-foreground">
          About 2.5 MB, downloaded once per tab and run in your browser.
        </p>
        <Skeleton width="100%" height={12} />
      </Card>
    );
  }
  if (state.status === 'unavailable') {
    return (
      <Callout variant="info" data-testid="explain-unavailable">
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
        <p className="mt-2 break-words text-xs">
          Decoder said: <code className="font-mono">{outcome.detail}</code>
        </p>
      )}
    </Callout>
  );
}

export interface ExplainBoxViewProps {
  decoder: DecoderState;
  /** The user's own Bitcoin addresses, to mark outputs that pay or imitate them. */
  owned: readonly OwnedAddress[];
  /** The caller's clock in milliseconds. The decoder never reads one itself. */
  now: () => number;
}

/** The explain box with its decoder and clock passed in, so tests can drive every state. */
export function ExplainBoxView({ decoder, owned, now }: ExplainBoxViewProps) {
  const id = useId();
  const [input, setInput] = useState('');
  const [network, setNetwork] = useState<Network>('mainnet');
  const [outcome, setOutcome] = useState<ExplainOutcome | undefined>(undefined);
  const ready = decoder.status === 'ready';

  function explain(value: string, nextNetwork: Network) {
    if (decoder.status !== 'ready') return;
    setOutcome(
      runExplain(decoder.decoder, { input: value, network: nextNetwork, nowMs: now(), owned }),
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

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <DecoderStatus state={decoder} />

      <form onSubmit={onSubmit} className="flex flex-col gap-3" aria-label="Explain">
        <label htmlFor={`${id}-input`} className="text-sm font-medium text-muted-foreground">
          Lightning invoice or raw transaction hex
        </label>
        <textarea
          id={`${id}-input`}
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={onKeyDown}
          aria-describedby={`${id}-hint`}
          placeholder="lnbc... or 0200000001..."
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          className={TEXTAREA_CLASS}
        />
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          Enter explains, Shift+Enter adds a line. Decoded in your browser: nothing is sent, signed
          or stored.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5">
            <span id={`${id}-network`} className="text-xs text-muted-foreground">
              Address format for outputs
            </span>
            <Select value={network} onValueChange={onNetworkChange}>
              <SelectTrigger className="h-10 w-40 gap-2 text-sm" aria-labelledby={`${id}-network`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {networks.map(option => (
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
        {outcome === undefined ? '' : announceOutcome(outcome)}
      </p>

      {outcome?.status === 'ok' && <ExplainResult view={outcome.view} />}
      {outcome?.status === 'error' && <ErrorDetails outcome={outcome} />}

      <section className="flex flex-col gap-2" aria-labelledby={`${id}-examples`}>
        <h2
          id={`${id}-examples`}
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
                onClick={() => {
                  setInput(example.value);
                  explain(example.value, network);
                }}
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

/** The box wired to the tab's decoder, the clock and the user's existing wallets. */
export function ExplainBox() {
  const decoder = useExplainDecoder();
  const wallets = useAtomValue(walletsAtom);
  const connected = useAtomValue(connectedAddressesAtom);

  return (
    <ExplainBoxView
      decoder={decoder}
      owned={ownedBitcoinAddresses(wallets, connected)}
      now={() => Date.now()}
    />
  );
}
