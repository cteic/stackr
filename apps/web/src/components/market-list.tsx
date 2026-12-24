'use client';

import { assetId, getMarketChangeClass, type ChartAsset } from '@/lib/chart-assets';
import { knownChange24h } from '@/lib/price-change';
import type { Chain, Currency, Price } from '@stackr/models';
import { usePrices } from '@stackr/queries';
import { formatChange, formatFiat } from '@stackr/services';
import { Card } from '@stackr/ui';

import { MissingChange } from './missing-change';

interface MarketListProps {
  options: ChartAsset[];
  selectedId: string;
  currency: Currency;
  onSelect: (id: string) => void;
}

const GROUPS: { kind: ChartAsset['kind']; label: string }[] = [
  { kind: 'crypto', label: 'Crypto' },
  { kind: 'tokenized', label: 'ETFs & Funds (Kraken)' },
  { kind: 'stock', label: 'Stocks' },
];

interface MarketRowProps {
  option: ChartAsset;
  active: boolean;
  price?: Price;
  currency: Currency;
  onSelect: (id: string) => void;
}

function MarketRow({ option, active, price, currency, onSelect }: MarketRowProps) {
  const id = assetId(option);
  const change = price ? knownChange24h(price) : null;
  return (
    <li>
      <button
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(id)}
        className={`grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 px-3 py-1.5 text-left text-xs transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
          active ? 'bg-primary/10' : ''
        }`}
      >
        <span className="truncate font-medium">{option.label}</span>
        {price && (
          <span className="flex flex-col items-end font-mono">
            <span>{formatFiat(price.fiatPrice, currency)}</span>
            {change === null ? (
              <MissingChange />
            ) : (
              <span className={getMarketChangeClass(change)}>{formatChange(change)}</span>
            )}
          </span>
        )}
      </button>
    </li>
  );
}

/**
 * Every chartable asset in one column, for picking with a click. Crypto rows
 * carry the last price and 24h change from one batched quote; funds and
 * stocks have no quote without a request per row, so they list by name.
 */
export function MarketList({ options, selectedId, currency, onSelect }: MarketListProps) {
  const chains: Chain[] = options.flatMap((option) =>
    option.kind === 'crypto' ? [option.chain] : []
  );
  const { data: prices } = usePrices(chains, currency);
  const priceByChain = new Map((prices ?? []).map((price) => [price.chain, price]));

  return (
    <Card className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <h2 className="border-b px-3 py-2 text-sm font-semibold">Assets</h2>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {GROUPS.map(({ kind, label }) => {
          const group = options.filter((option) => option.kind === kind);
          if (group.length === 0) return null;
          return (
            <section key={kind} aria-label={label}>
              <h3 className="px-3 pt-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                {label}
              </h3>
              <ul>
                {group.map((option) => (
                  <MarketRow
                    key={assetId(option)}
                    option={option}
                    active={assetId(option) === selectedId}
                    price={option.kind === 'crypto' ? priceByChain.get(option.chain) : undefined}
                    currency={currency}
                    onSelect={onSelect}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Card>
  );
}
