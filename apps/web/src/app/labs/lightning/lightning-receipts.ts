import { z } from 'zod';

export const MAX_RECEIPT_BYTES = 128 * 1024;
const MAX_RECEIPTS = 200;

const safeSats = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const receiptSchema = z.strictObject({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/),
  direction: z.enum(['sent', 'received']),
  amountSats: safeSats,
  feeSats: safeSats.optional(),
  status: z.enum(['settled', 'pending', 'unknown', 'failed', 'paid-no-result']),
  timestamp: z.iso.datetime({ precision: 3 }),
  description: z
    .string()
    .trim()
    .min(1)
    .max(140)
    .refine((text) => !Array.from(text).some((char) => char.charCodeAt(0) < 32))
    .optional(),
  simulated: z.boolean().optional(),
});

const fileSchema = z.strictObject({
  version: z.literal(1),
  receipts: z.array(receiptSchema).min(1).max(MAX_RECEIPTS),
});

export type LightningReceipt = z.infer<typeof receiptSchema>;

export const STATUS_LABEL: Record<LightningReceipt['status'], string> = {
  settled: 'Settled',
  pending: 'Pending',
  unknown: 'Payment unconfirmed',
  failed: 'Payment failed',
  'paid-no-result': 'Paid, no result',
};

export function parseLightningReceipts(text: string): LightningReceipt[] {
  if (
    text.length > MAX_RECEIPT_BYTES ||
    new TextEncoder().encode(text).length > MAX_RECEIPT_BYTES
  ) {
    throw new Error('Choose a JSON file smaller than 128 KB.');
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not valid JSON.');
  }

  const parsed = fileSchema.safeParse(data);
  if (!parsed.success) {
    throw new Error('This is not a valid Lightning receipt file (version 1).');
  }

  const ids = new Set<string>();
  for (const receipt of parsed.data.receipts) {
    if (ids.has(receipt.id)) {
      throw new Error('This file has more than one receipt with the same ID.');
    }
    ids.add(receipt.id);
  }

  return [...parsed.data.receipts].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export const EXAMPLE_RECEIPTS: LightningReceipt[] = [
  {
    id: 'example-paid',
    direction: 'sent',
    amountSats: 21,
    feeSats: 1,
    status: 'settled',
    timestamp: '2026-12-03T19:00:00.000Z',
    description: 'Bitcoin fee report received',
    simulated: true,
  },
  {
    id: 'example-no-result',
    direction: 'sent',
    amountSats: 21,
    feeSats: 1,
    status: 'paid-no-result',
    timestamp: '2026-12-03T18:55:00.000Z',
    description: 'Bitcoin fee report unavailable',
    simulated: true,
  },
  {
    id: 'example-received',
    direction: 'received',
    amountSats: 100,
    status: 'settled',
    timestamp: '2026-12-03T18:50:00.000Z',
    description: 'Lightning invoice',
    simulated: true,
  },
  {
    id: 'example-pending',
    direction: 'sent',
    amountSats: 10,
    status: 'pending',
    timestamp: '2026-12-03T18:45:00.000Z',
    description: 'Waiting for settlement',
    simulated: true,
  },
  {
    id: 'example-unknown',
    direction: 'sent',
    amountSats: 12,
    status: 'unknown',
    timestamp: '2026-12-03T18:40:00.000Z',
    description: 'Payment status unavailable',
    simulated: true,
  },
];
