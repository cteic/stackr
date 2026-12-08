'use client';

import {
  getLightningReceiptStatus,
  type LightningReceiptSource,
} from '@/lib/lightning-receipt-display';
import { Button, Callout, Card } from '@stackr/ui';
import { useState, type ChangeEvent } from 'react';

import { LightningReceiptList } from './lightning-receipt-list';
import {
  EXAMPLE_RECEIPTS,
  MAX_RECEIPT_BYTES,
  parseLightningReceipts,
  type LightningReceipt,
} from './lightning-receipts';

export function LightningReceiptView() {
  const [receipts, setReceipts] = useState<LightningReceipt[]>([]);
  const [isReading, setIsReading] = useState(false);
  const [error, setError] = useState<string>();
  const [source, setSource] = useState<LightningReceiptSource>();

  async function importReceipts(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;

    setError(undefined);
    setIsReading(true);
    try {
      if (file.size > MAX_RECEIPT_BYTES) throw new Error('Choose a JSON file smaller than 128 KB.');
      const text = await file.text().catch(() => {
        throw new Error('Could not read the file. Try selecting it again.');
      });
      setReceipts(parseLightningReceipts(text));
      setSource('import');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not import receipts.');
    } finally {
      setIsReading(false);
    }
  }

  return (
    <>
      <Card className="space-y-4 p-4">
        <LightningReceiptImportControls
          isReading={isReading}
          canClear={source !== undefined}
          onImport={(event) => void importReceipts(event)}
          onLoadExamples={() => {
            setError(undefined);
            setReceipts(EXAMPLE_RECEIPTS);
            setSource('example');
          }}
          onClear={() => {
            setError(undefined);
            setReceipts([]);
            setSource(undefined);
          }}
        />
        <LightningReceiptFeedback
          error={error}
          status={getLightningReceiptStatus(isReading, source, receipts.length)}
        />
      </Card>
      {source === 'import' ? (
        <Callout variant="info">
          Statuses come from the file. Stackr has not independently verified these payments.
        </Callout>
      ) : null}
      {receipts.length > 0 ? <LightningReceiptList receipts={receipts} /> : null}
    </>
  );
}

function LightningReceiptImportControls({
  isReading,
  canClear,
  onImport,
  onLoadExamples,
  onClear,
}: {
  isReading: boolean;
  canClear: boolean;
  onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onLoadExamples: () => void;
  onClear: () => void;
}) {
  return (
    <>
      <div>
        <label htmlFor="lightning-file" className="block text-sm font-medium">
          Import a Lightning receipt file
        </label>
        <p id="lightning-file-hint" className="mb-2 text-sm text-muted-foreground">
          Version 1 JSON, up to 128 KB. Loading a new file replaces the current list.
        </p>
        <input
          id="lightning-file"
          type="file"
          accept=".json,application/json"
          aria-describedby="lightning-file-hint"
          onChange={onImport}
          disabled={isReading}
          className="max-w-full rounded-sm text-sm focus-visible:outline focus-visible:outline-2"
        />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={isReading} onClick={onLoadExamples}>
          Load simulated examples
        </Button>
        {canClear ? (
          <Button variant="ghost" disabled={isReading} onClick={onClear}>
            Clear receipts
          </Button>
        ) : null}
      </div>
    </>
  );
}

function LightningReceiptFeedback({ error, status }: { error?: string; status: string }) {
  return (
    <>
      {error ? (
        <p role="alert" className="text-sm text-red-400">
          {error}
        </p>
      ) : null}
      <p role="status" className="text-sm text-muted-foreground">
        {status}
      </p>
    </>
  );
}
