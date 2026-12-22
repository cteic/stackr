'use client';

import { Header } from '@/components/header';
import { READ_TOOL, sampleReadRequest } from '@/lib/agent-read-tool';
import { btcUnitAtom, hideBalanceAtom } from '@/lib/settings-store';
import {
  deriveTour,
  INITIAL_TOUR_STATE,
  TOUR_PROMPTS,
  TOUR_QUESTIONS,
  type TourAnswer,
  type TourQuestion,
} from '@/lib/tour/tour-model';
import { useAfterlightActive } from '@/lib/use-afterlight-active';
import { Card } from '@stackr/ui';
import { useAtomValue } from 'jotai';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';

const SOURCE_LABEL: Record<TourAnswer['source'], string> = {
  'wallet-read': 'Sample wallet reads',
  'local-activity': 'Sample activity list',
  'sample-book': 'Sample order book',
  'live-book': 'Live order book',
};

const LIMITS = [
  'It reads one public address per call. It has no view of a whole account or a wallet list.',
  'It cannot sign a message or a transaction.',
  'It cannot send, pay, swap or place an order.',
  'It never asks for a private key, a seed phrase or a signature, and rejects a call that includes one.',
];

const QUESTION_CLASS =
  'afterlight-control min-h-12 cursor-pointer rounded-md border px-4 text-left text-sm font-semibold transition-colors';

export default function AgentPage() {
  const [question, setQuestion] = useState<TourQuestion>('holdings');
  const hideBalance = useAtomValue(hideBalanceAtom);
  const btcUnit = useAtomValue(btcUnitAtom);
  const afterlightActive = useAfterlightActive();

  // Every answer is worked out here from the tour's fixed sample ledger, with
  // its one sample deposit present so each question has something to cite. No
  // request is sent on load or on click: not to /mcp, a model or a wallet.
  const { answer } = deriveTour({
    ...INITIAL_TOUR_STATE,
    receipt: true,
    question,
    masked: hideBalance,
    unit: btcUnit,
  });

  return (
    <>
      <Header />
      <main className="page-shell flex flex-1 flex-col">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs uppercase tracking-widest text-success">Read only</p>
            <h1 className="mt-1 text-2xl font-bold">Agent</h1>
          </div>
          <p className="max-w-md text-sm text-muted-foreground">
            Give your AI agent a view of an address, not the keys. This page explains the read tool
            and shows sample answers. It sends nothing.
          </p>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-4">
            <Card className="overflow-hidden">
              {afterlightActive && (
                <Image
                  unoptimized
                  src="/afterlight/agent.webp"
                  alt=""
                  width={680}
                  height={652}
                  className="aspect-[16/10] w-full object-cover object-top"
                />
              )}
              <div className="p-4">
                <h2 className="text-sm font-semibold">What the read tool can do</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Stackr serves one read tool to agents,{' '}
                  <code className="font-mono text-foreground">{READ_TOOL.name}</code>. Given a chain
                  and one public address, it returns that address&apos;s current balance, valued in
                  a fiat currency at the live price. The data is public on-chain data.
                </p>
                <dl className="mt-4 flex flex-col gap-3 text-sm">
                  {READ_TOOL.arguments.map((argument) => (
                    <div key={argument.name}>
                      <dt className="font-mono text-xs text-foreground">
                        {argument.name}{' '}
                        <span className="text-muted-foreground">
                          {argument.required ? '(required)' : '(optional)'}
                        </span>
                      </dt>
                      <dd className="mt-0.5 text-muted-foreground">{argument.description}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Card>

            <Card className="p-4">
              <h2 className="text-sm font-semibold">What it cannot do</h2>
              <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
                {LIMITS.map((limit) => (
                  <li key={limit}>{limit}</li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-muted-foreground">
                You keep the keys. To watch an address yourself,{' '}
                <Link
                  href="/wallet/add"
                  className="rounded-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  add a wallet
                </Link>
                .
              </p>
            </Card>
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Sample questions</h2>
                <span className="rounded-sm bg-warning/15 px-1.5 py-0.5 text-xs text-warning">
                  Sample answers · not your data
                </span>
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                Three questions answered from a fixed two-asset sample ledger at example EUR prices.
                The answers are worked out in this tab. No model is called.
              </p>
              <div
                role="group"
                aria-label="Sample questions"
                className="mt-4 grid gap-2 sm:grid-cols-3"
              >
                {TOUR_QUESTIONS.map((option) => {
                  const active = option === question;
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setQuestion(option)}
                      className={`${QUESTION_CLASS} ${
                        active
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border text-foreground hover:bg-secondary'
                      }`}
                    >
                      {TOUR_PROMPTS[option]}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 border-t pt-4">
                <p className="font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  Sample answer
                </p>
                <p
                  className="mt-2 text-base leading-relaxed [overflow-wrap:anywhere]"
                  data-testid="agent-answer"
                  aria-live="polite"
                >
                  {answer.text}
                </p>
                <p className="mt-4 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <span
                    className="rounded-sm border px-2 py-1 font-mono text-xs text-foreground"
                    data-testid="agent-source"
                  >
                    Source: {SOURCE_LABEL[answer.source]}
                  </span>
                  {answer.basis}
                </p>
                <p className="mt-4 font-mono text-xs uppercase tracking-widest text-muted-foreground">
                  {answer.source === 'wallet-read'
                    ? 'Sample read requests behind this answer'
                    : 'Sample source behind this answer'}
                </p>
                <pre
                  className="mt-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed text-secondary-foreground"
                  data-testid="agent-evidence"
                >
                  {answer.payload}
                </pre>
              </div>
            </Card>

            <Card className="p-4">
              <h2 className="text-sm font-semibold">Sample request shape</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                An MCP client sends a call like this to{' '}
                <code className="font-mono text-foreground">{READ_TOOL.endpoint}</code> for each
                address it wants to read. This is an example only. This page does not send it.
              </p>
              <pre
                className="mt-3 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed text-secondary-foreground"
                data-testid="agent-request-shape"
              >
                {sampleReadRequest()}
              </pre>
              <p className="mt-3 text-xs text-muted-foreground">
                A real call sends that public address to a balance provider. Any other argument is
                refused.
              </p>
            </Card>
          </div>
        </div>
      </main>
    </>
  );
}
