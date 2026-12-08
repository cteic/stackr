'use client';

import { NarrowPage } from '@/components/narrow-page';
import { currencyAtom } from '@/lib/settings-store';
import { currencyMeta, CurrencySchema } from '@stackr/models';
import {
  Card,
  NonCustodialNotice,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@stackr/ui';
import { useAtomValue, useSetAtom } from 'jotai';

const currencies = CurrencySchema.options;

export default function SettingsPage() {
  const currency = useAtomValue(currencyAtom);
  const setCurrency = useSetAtom(currencyAtom);

  return (
    <NarrowPage align="top">
      <h1 className="text-2xl font-bold mb-6">Settings</h1>

      <Card className="p-4">
        <h2 className="text-sm font-semibold mb-3">Display</h2>
        <div className="space-y-1.5">
          <label htmlFor="currency" className="text-sm font-medium text-muted-foreground">
            Currency
          </label>
          <Select
            value={currency}
            onValueChange={(value) => {
              const parsed = CurrencySchema.safeParse(value);
              if (parsed.success) setCurrency(parsed.data);
            }}
          >
            <SelectTrigger id="currency">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {currencies.map((c) => (
                <SelectItem key={c} value={c}>
                  {currencyMeta[c].symbol} {currencyMeta[c].name} ({c.toUpperCase()})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      <NonCustodialNotice className="mt-4" />
    </NarrowPage>
  );
}
