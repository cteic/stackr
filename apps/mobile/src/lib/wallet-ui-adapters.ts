import { chainMeta, type Currency, type Price, type Transaction } from '@stackr/models';
import { formatFiat } from '@stackr/services';
import type { ActivityItem, SignRequestField } from '@stackr/wallet-ui';

import type { AccountBalance } from './queries';
import type { SignRequest } from './sign-requests';

/**
 * Pure adapters bridging `@stackr/models` and mobile queue shapes into
 * `@stackr/wallet-ui` component props.
 */
export function toActivityItems(transactions: Transaction[]): ActivityItem[] {
  return transactions.map((tx) => ({
    id: `${tx.chain}-${tx.hash}`,
    chain: tx.chain,
    direction: tx.type,
    amount: tx.amount,
    symbol: chainMeta[tx.chain].symbol,
    timestamp: tx.timestamp,
    status: tx.confirmed ? 'confirmed' : 'pending',
    counterparty: tx.counterparty,
  }));
}

export interface SignRequestSheetData {
  origin: string;
  originVerified: boolean;
  chain: SignRequest['chain'];
  title: string;
  summary: string;
  fields: SignRequestField[];
  warning?: string;
}

export function toSignRequestSheetData(request: SignRequest): SignRequestSheetData {
  const isMessage = request.kind === 'message';
  return {
    origin: request.origin,
    originVerified: request.originVerified,
    chain: request.chain,
    title: isMessage ? 'Sign message' : 'Sign transaction',
    summary: isMessage
      ? 'Review the message below before holding to approve.'
      : 'Review the transaction details below before holding to approve.',
    fields: [
      { label: 'Kind', value: request.kind },
      { label: 'Payload', value: request.display },
    ],
    warning: request.warning,
  };
}

export interface PortfolioTotalState {
  totalFiat: number;
  displayText: string;
  isIncomplete: boolean;
}

export function derivePortfolioTotal(params: {
  accountCount: number;
  balances: AccountBalance[] | undefined;
  prices: Price[] | undefined;
  currency: Currency;
  balancesPending: boolean;
  pricesPending: boolean;
  hasError: boolean;
}): PortfolioTotalState {
  const { accountCount, balances, prices, currency, balancesPending, pricesPending, hasError } =
    params;

  if (accountCount === 0) {
    return { totalFiat: 0, displayText: formatFiat(0, currency), isIncomplete: false };
  }

  const loadingInitial =
    (balancesPending && balances === undefined) || (pricesPending && prices === undefined);
  if (loadingInitial) {
    return { totalFiat: 0, displayText: 'Loading…', isIncomplete: false };
  }

  let totalFiat = 0;
  let pricedCount = 0;
  for (const entry of balances ?? []) {
    const price = prices?.find((p) => p.chain === entry.balance.chain);
    if (price === undefined) continue;
    const numeric = parseFloat(entry.balance.balance);
    if (Number.isFinite(numeric)) {
      totalFiat += numeric * price.fiatPrice;
      pricedCount += 1;
    }
  }

  const missingData =
    hasError || (balances?.length ?? 0) < accountCount || pricedCount < (balances?.length ?? 0);

  if (pricedCount === 0 && missingData) {
    return { totalFiat: 0, displayText: '—', isIncomplete: true };
  }

  return {
    totalFiat,
    displayText: formatFiat(totalFiat, currency),
    isIncomplete: missingData,
  };
}

/**
 * True when any account held by this device's keys has a non-zero balance.
 * Reads token amounts, not fiat, so a missing price cannot hide real funds.
 */
export function hasOwnedFunds(balances: readonly AccountBalance[] | undefined): boolean {
  return (balances ?? []).some((entry) => {
    const amount = Number.parseFloat(entry.balance.balance);
    return Number.isFinite(amount) && amount > 0;
  });
}
