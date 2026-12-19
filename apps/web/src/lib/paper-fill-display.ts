import type { PaperFill } from '@stackr/features';

export interface PaperFillAmounts {
  /** The fee charged on this fill, or null when none was taken. */
  feeUsd: number | null;
  /** Profit or loss from the price move alone, or null when the fill closed nothing. */
  tradePnlUsd: number | null;
}

const CENT = 0.005;

/**
 * Split a paper fill's net realized PnL into its fee and its price PnL, so an
 * opening fee is never shown as a trading loss. A liquidation forfeits the
 * position's margin and takes no separate fee.
 */
export function paperFillAmounts(fill: PaperFill): PaperFillAmounts {
  if (fill.kind === 'cancelled') return { feeUsd: null, tradePnlUsd: null };
  if (fill.kind === 'liquidation') return { feeUsd: null, tradePnlUsd: fill.realizedPnlUsd };
  const tradePnlUsd = fill.realizedPnlUsd + fill.feeUsd;
  const closedNothing = fill.kind !== 'close' && Math.abs(tradePnlUsd) < CENT;
  return {
    feeUsd: fill.feeUsd > 0 ? fill.feeUsd : null,
    tradePnlUsd: closedNothing ? null : tradePnlUsd,
  };
}
