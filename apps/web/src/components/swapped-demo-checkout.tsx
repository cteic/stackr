'use client';

import { Button, Callout, Card } from '@stackr/ui';
import { useEffect, useState } from 'react';

/**
 * A stand-in for the Swapped checkout, shown when this deployment has no
 * Swapped keys. It takes no payment and sends nothing: it walks the same order
 * states Swapped reports on a real purchase, so the page around it can be built
 * and tested before a merchant account exists.
 */
export interface SwappedDemoCheckoutProps {
  assetLabel: string;
  walletLabel: string;
  address: string;
  /** Milliseconds each state is held. Tests pass a short value. */
  stepMs?: number;
}

/** The buy order states, named as Swapped's webhooks name them. */
type OrderStatus = 'payment_pending' | 'order_broadcasted' | 'order_completed' | 'order_cancelled';

const STATUS_COPY: Record<OrderStatus, string> = {
  payment_pending: 'Waiting for the payment to clear.',
  order_broadcasted: 'Payment cleared. The transfer is on its way to your address.',
  order_completed: 'Done. On a real order the coins would now be at your address.',
  order_cancelled: 'The payment was declined. Nothing was charged.',
};

const PROGRESS: readonly OrderStatus[] = [
  'payment_pending',
  'order_broadcasted',
  'order_completed',
];

function isFinal(status: OrderStatus): boolean {
  return status === 'order_completed' || status === 'order_cancelled';
}

export function SwappedDemoCheckout({
  assetLabel,
  walletLabel,
  address,
  stepMs = 1500,
}: SwappedDemoCheckoutProps) {
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [declines, setDeclines] = useState(false);

  useEffect(() => {
    if (status === null || isFinal(status)) return;
    const next: OrderStatus =
      status === 'order_broadcasted' || !declines
        ? (PROGRESS[PROGRESS.indexOf(status) + 1] ?? 'order_completed')
        : 'order_cancelled';
    const timer = setTimeout(() => setStatus(next), stepMs);
    return () => clearTimeout(timer);
  }, [status, declines, stepMs]);

  function pay(declined: boolean) {
    setDeclines(declined);
    setStatus('payment_pending');
  }

  return (
    <Card className="mx-auto w-full max-w-[400px] p-4">
      <Callout variant="info">Demo checkout. No payment is taken and no crypto is sent.</Callout>

      <dl className="mt-4 space-y-2 text-sm">
        <div>
          <dt className="text-muted-foreground">Buying</dt>
          <dd className="font-medium">{assetLabel}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Delivering to</dt>
          <dd className="font-medium">{walletLabel}</dd>
          <dd className="break-all font-mono text-xs text-muted-foreground">{address}</dd>
        </div>
      </dl>

      {status === null ? (
        <div className="mt-4 space-y-2">
          <Button className="w-full" onClick={() => pay(false)}>
            Simulate a payment
          </Button>
          <Button variant="outline" className="w-full" onClick={() => pay(true)}>
            Simulate a declined payment
          </Button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          <ol className="space-y-1 font-mono text-xs">
            {(status === 'order_cancelled' ? [status] : PROGRESS).map((step) => (
              <li
                key={step}
                aria-current={step === status ? 'step' : undefined}
                className={step === status ? 'text-primary' : 'text-muted-foreground'}
              >
                {step}
              </li>
            ))}
          </ol>
          <p role="status" className="text-sm">
            {STATUS_COPY[status]}
          </p>
          {status === 'order_cancelled' && (
            <Button className="w-full" onClick={() => pay(false)}>
              Try the payment again
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
