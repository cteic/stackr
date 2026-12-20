import {
  signAndApproveHyperliquidBuilderFee,
  signAndSubmitHyperliquidAction,
} from '@/lib/hyperliquid-wallet';
import type { Eip1193Provider } from '@/lib/hyperliquid-wallet';
import { runLiveSignerAction, type TradeExecutionMode } from '@/lib/trade-mode';
import type { HyperliquidExchangeResult, HyperliquidL1Action } from '@stackr/services';

/**
 * Sign and submit an order or cancel, but only in a live mode. In paper mode
 * the wallet is never asked to sign and the result is null.
 */
export function submitLiveHyperliquidAction(params: {
  mode: TradeExecutionMode;
  provider: Eip1193Provider;
  account: string;
  action: HyperliquidL1Action;
}): Promise<HyperliquidExchangeResult | null> {
  return runLiveSignerAction(params.mode, (network) =>
    signAndSubmitHyperliquidAction({
      provider: params.provider,
      account: params.account,
      action: params.action,
      isTestnet: network === 'testnet',
    })
  );
}

/** Approve the builder fee, but only in a live mode. In paper mode the result is null. */
export function approveLiveBuilderFee(params: {
  mode: TradeExecutionMode;
  provider: Eip1193Provider;
  account: string;
  builder: string;
  maxFeeRate: string;
}): Promise<HyperliquidExchangeResult | null> {
  return runLiveSignerAction(params.mode, (network) =>
    signAndApproveHyperliquidBuilderFee({
      provider: params.provider,
      account: params.account,
      builder: params.builder,
      maxFeeRate: params.maxFeeRate,
      isTestnet: network === 'testnet',
    })
  );
}
