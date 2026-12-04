import { Badge, Card } from '@stackr/ui';
import { type LightningReceipt, STATUS_LABEL } from './lightning-receipts';

const sats = new Intl.NumberFormat('en-IE');
const utcTime = new Intl.DateTimeFormat('en-IE', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
});

function formatSats(amount: number): string {
  return `${sats.format(amount)} ${amount === 1 ? 'sat' : 'sats'}`;
}

export function LightningReceiptList({ receipts }: { receipts: LightningReceipt[] }) {
  return (
    <ul className="space-y-3" aria-label="Lightning receipts">
      {receipts.map(receipt => (
        <li key={receipt.id}>
          <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="mr-auto min-w-0 break-words">
                {receipt.description ?? 'Lightning payment'}
              </strong>
              {receipt.simulated ? <Badge variant="info">Simulated</Badge> : null}
              <Badge variant={receipt.status === 'settled' ? 'success' : 'default'}>
                {STATUS_LABEL[receipt.status]}
              </Badge>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Direction</dt>
                <dd>{receipt.direction === 'sent' ? 'Outgoing' : 'Incoming'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Receipt amount</dt>
                <dd className="break-all tabular-nums">{formatSats(receipt.amountSats)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Fee</dt>
                <dd className="break-all tabular-nums">
                  {receipt.feeSats === undefined ? 'Not reported' : formatSats(receipt.feeSats)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Recorded at</dt>
                <dd>
                  <time dateTime={receipt.timestamp}>
                    {utcTime.format(new Date(receipt.timestamp))} UTC
                  </time>
                </dd>
              </div>
            </dl>
          </Card>
        </li>
      ))}
    </ul>
  );
}
