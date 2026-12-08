import { getLightningReceiptDisplay } from '@/lib/lightning-receipt-display';
import { Badge, Card } from '@stackr/ui';

import { STATUS_LABEL, type LightningReceipt } from './lightning-receipts';

export function LightningReceiptList({ receipts }: { receipts: LightningReceipt[] }) {
  return (
    <ul className="space-y-3" aria-label="Lightning receipts">
      {receipts.map((receipt) => {
        const display = getLightningReceiptDisplay(receipt);
        return (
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
                  <dd>{display.direction}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Receipt amount</dt>
                  <dd className="break-all tabular-nums">{display.amount}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Fee</dt>
                  <dd className="break-all tabular-nums">{display.fee}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Recorded at</dt>
                  <dd>
                    <time dateTime={receipt.timestamp}>{display.recordedAt}</time>
                  </dd>
                </div>
              </dl>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
