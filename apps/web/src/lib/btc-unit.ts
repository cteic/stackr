import { chainMeta } from '@stackr/models';
import type { Balance } from '@stackr/models';
import { formatCoinAmount } from '@stackr/services';

import type { BtcUnit } from './settings-store';

const INTEGER_RE = /^\d+$/;

/**
 * A Bitcoin balance in sats, read straight from the integer `rawBalance`.
 *
 * The count never passes through the decimal BTC string, so no sat can be
 * lost to a rounded or truncated display value. Anything that is not a plain
 * non-negative integer string returns null and the caller keeps the BTC text.
 */
export function formatSats(rawBalance: string): string | null {
  const trimmed = rawBalance.trim();
  if (!INTEGER_RE.test(trimmed)) return null;
  return `${formatCoinAmount(BigInt(trimmed).toString())} sats`;
}

/**
 * The amount line for a wallet balance. Only a Bitcoin balance follows the
 * chosen unit. Every other chain keeps its coin amount and ticker.
 */
export function formatBalanceAmount(balance: Balance, unit: BtcUnit): string {
  const coinText = `${formatCoinAmount(balance.balance)} ${chainMeta[balance.chain].symbol}`;
  if (balance.chain !== 'btc' || unit !== 'sats') return coinText;
  return formatSats(balance.rawBalance) ?? coinText;
}
