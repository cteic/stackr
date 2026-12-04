import type { LightningReceipt } from '@/app/labs/lightning/lightning-receipts';

const sats = new Intl.NumberFormat('en-IE');
const utcTime = new Intl.DateTimeFormat('en-IE', {
  dateStyle: 'medium',
  timeStyle: 'medium',
  timeZone: 'UTC',
});

function formatSats(amount: number): string {
  return `${sats.format(amount)} ${amount === 1 ? 'sat' : 'sats'}`;
}

export function getLightningReceiptDisplay(
  receipt: Pick<LightningReceipt, 'amountSats' | 'direction' | 'feeSats' | 'timestamp'>,
) {
  return {
    direction: receipt.direction === 'sent' ? 'Outgoing' : 'Incoming',
    amount: formatSats(receipt.amountSats),
    fee: receipt.feeSats === undefined ? 'Not reported' : formatSats(receipt.feeSats),
    recordedAt: `${utcTime.format(new Date(receipt.timestamp))} UTC`,
  };
}

export type LightningReceiptSource = 'example' | 'import';

export function getLightningReceiptStatus(
  isReading: boolean,
  source: LightningReceiptSource | undefined,
  count: number,
): string {
  if (isReading) return 'Reading receipt file…';
  if (source === 'import') return `${count} imported ${count === 1 ? 'receipt' : 'receipts'}.`;
  if (source === 'example') return 'Simulated examples loaded.';
  return 'No receipts loaded.';
}
