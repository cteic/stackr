export type TradeExecutionMode = 'paper' | 'testnet' | 'mainnet';

export type LiveTradeNetwork = 'testnet' | 'mainnet';

export const PAPER_BANNER_TEXT = 'Simulated: no real funds';

export function isLiveTradeMode(mode: TradeExecutionMode): mode is LiveTradeNetwork {
  return mode === 'testnet' || mode === 'mainnet';
}

/**
 * Network used for read-only market data. Paper mode simulates fills against
 * mainnet prices, but it never signs anything.
 */
export function marketDataNetwork(mode: TradeExecutionMode): LiveTradeNetwork {
  return mode === 'testnet' ? 'testnet' : 'mainnet';
}

/**
 * Run a signer-backed action only in a live mode. In paper mode the action is
 * never invoked and the result is null, so no wallet prompt can be reached.
 */
export async function runLiveSignerAction<T>(
  mode: TradeExecutionMode,
  action: (network: LiveTradeNetwork) => Promise<T>
): Promise<T | null> {
  if (!isLiveTradeMode(mode)) return null;
  return action(mode);
}

/**
 * Live cancel controls appear only in a live mode, and only when the account
 * being viewed is the wallet that would sign the cancel.
 */
export function canCancelLiveOrders(params: {
  mode: TradeExecutionMode;
  connectedSigner: string | null;
  viewedAddress: string;
}): boolean {
  if (!isLiveTradeMode(params.mode) || params.connectedSigner === null) return false;
  return params.connectedSigner.toLowerCase() === params.viewedAddress.trim().toLowerCase();
}

export function withPaperMarker(message: string): string {
  return `${message} (paper)`;
}

/**
 * Whether Hyperliquid's recorded builder-fee approval covers the fee Stackr
 * charges. Both values are in tenths of a basis point; 0 means no approval.
 */
export function isBuilderFeeApproved(
  maxBuilderFee: number | undefined,
  feeTenthsBps: number
): boolean {
  return maxBuilderFee !== undefined && maxBuilderFee > 0 && maxBuilderFee >= feeTenthsBps;
}
