'use client';

import { NarrowPage } from '@/components/narrow-page';
import { Segmented } from '@/components/tour/tour-ui';
import {
  btcUnitAtom,
  currencyAtom,
  hideBalanceAtom,
  motionAtom,
  toggleHideBalanceAtom,
  type BtcUnit,
  type MotionPreference,
} from '@/lib/settings-store';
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
import { useAtom, useAtomValue, useSetAtom } from 'jotai';

const currencies = CurrencySchema.options;

const UNIT_OPTIONS: { value: BtcUnit; label: string }[] = [
  { value: 'btc', label: 'BTC' },
  { value: 'sats', label: 'sats' },
];

const MOTION_OPTIONS: { value: MotionPreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'reduced', label: 'Reduced' },
];

export default function SettingsPage() {
  const currency = useAtomValue(currencyAtom);
  const setCurrency = useSetAtom(currencyAtom);
  const [btcUnit, setBtcUnit] = useAtom(btcUnitAtom);
  const [motion, setMotion] = useAtom(motionAtom);
  const hideBalance = useAtomValue(hideBalanceAtom);
  const toggleHideBalance = useSetAtom(toggleHideBalanceAtom);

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
        <div className="mt-4 space-y-1.5">
          <p className="text-sm font-medium text-muted-foreground">Bitcoin unit</p>
          <Segmented
            label="Bitcoin unit"
            options={UNIT_OPTIONS}
            value={btcUnit}
            onChange={setBtcUnit}
          />
          <p className="text-xs text-muted-foreground">
            Applies to Bitcoin amounts only. Other chains and fiat totals do not change.
          </p>
        </div>
        <div className="mt-4 space-y-1.5">
          <p className="text-sm font-medium text-muted-foreground">Motion</p>
          <Segmented label="Motion" options={MOTION_OPTIONS} value={motion} onChange={setMotion} />
          <p className="text-xs text-muted-foreground">
            System follows your device setting. Reduced shows stills and stops looping animation.
          </p>
        </div>
      </Card>

      <Card className="mt-4 p-4">
        <h2 className="text-sm font-semibold mb-3">Privacy</h2>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p id="hide-balances-label" className="text-sm font-medium text-muted-foreground">
            Hide balances
          </p>
          <button
            type="button"
            role="switch"
            aria-checked={hideBalance}
            aria-labelledby="hide-balances-label"
            onClick={toggleHideBalance}
            className="afterlight-control inline-flex min-h-11 min-w-20 cursor-pointer items-center justify-center rounded-md border border-input bg-card px-4 font-mono text-[13px] text-foreground transition-colors hover:bg-secondary"
          >
            {hideBalance ? 'Hidden' : 'Shown'}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          The same switch as the eye in the header. Amounts are removed from the page, not blurred.
        </p>
      </Card>

      <NonCustodialNotice className="mt-4" />
    </NarrowPage>
  );
}
