import type { BtcTransaction } from '@stackr/models';
import { formatBaseUnits, formatUtcDateTime } from '@stackr/services';

const BTC_DECIMALS = 8;

export type NetEffectDirection = 'incoming' | 'outgoing' | 'self' | 'none' | 'unknown';

export interface BtcNetEffect {
  /** Sats the watched addresses spent as inputs. */
  spent: number | null;
  /** Sats the watched addresses received as outputs (change included). */
  received: number;
  /** received - spent. Negative when the wallet paid out. */
  net: number | null;
  /**
   * `incoming`: net gain. `outgoing`: net loss. `self`: watched addresses on
   * both sides with no external input or output, so only the fee left the
   * wallet. `none`: no watched address is involved. `unknown`: a watched
   * input value was missing.
   */
  direction: NetEffectDirection;
}

/**
 * What the transaction did to the user's wallet, summed across every watched
 * address. Bitcoin has no "from" and "to": a send spends the wallet's UTXOs as
 * inputs and usually returns change to the wallet as an output. Counting only
 * outputs (as a naive feed does) reports that send as a receive of the change.
 * Netting inputs against outputs gives the true figure.
 */
export function computeBtcNetEffect(
  tx: BtcTransaction,
  watched: ReadonlySet<string>
): BtcNetEffect {
  const watchedInputs = tx.inputs.filter((i) => i.address !== null && watched.has(i.address));
  const received = tx.outputs
    .filter((o) => o.address !== null && watched.has(o.address))
    .reduce((sum, o) => sum + o.value, 0);
  let spent = 0;
  for (const input of watchedInputs) {
    if (input.value === null) return { spent: null, received, net: null, direction: 'unknown' };
    spent += input.value;
  }
  const net = received - spent;

  let direction: NetEffectDirection = 'none';
  if (spent > 0 || received > 0) {
    const allOutputsWatched = tx.outputs.every((o) => o.address !== null && watched.has(o.address));
    if (spent > 0 && watchedInputs.length === tx.inputs.length && allOutputsWatched)
      direction = 'self';
    else direction = net >= 0 ? 'incoming' : 'outgoing';
  }

  return { spent, received, net, direction };
}

/** Sats to a BTC string with all eight decimals, e.g. 57300 → "0.00057300". */
export function formatSats(sats: number): string {
  return formatBaseUnits(sats, BTC_DECIMALS);
}

export interface BtcTxRowView {
  key: string;
  /** Address, or a label such as "Coinbase" or "OP_RETURN" when there is none. */
  label: string;
  /** True when `label` is a real address the user can copy. */
  isAddress: boolean;
  /** BTC amount with eight decimals, or null when unknown (coinbase input). */
  amountText: string | null;
  /** Script type as Esplora names it, e.g. "v0_p2wpkh". */
  scriptType: string | null;
  /** True when this address is one of the user's watched wallets. */
  isMine: boolean;
}

export type BtcTxStatusView =
  | {
      confirmed: true;
      blockHeight: number;
      blockTimeText: string;
      /** Null until the chain tip is known. */
      confirmations: number | null;
    }
  | { confirmed: false };

export interface BtcTxDetailView {
  txid: string;
  status: BtcTxStatusView;
  feeText: string;
  feeSats: number;
  /** Fee rate in sat/vB, rounded to two decimals, e.g. "1.07". */
  feeRateText: string;
  vsize: number;
  weight: number;
  size: number;
  inputs: BtcTxRowView[];
  outputs: BtcTxRowView[];
  totalOutText: string;
  netEffect: BtcNetEffect;
  /** Signed BTC string, or null when the net effect is unknown or no watched address is involved. */
  netEffectText: string | null;
  flags: BtcTransaction['flags'];
}

function scriptLabel(scriptType: string): string {
  return scriptType === 'op_return' ? 'OP_RETURN' : 'Non-standard script';
}

function confirmationsFor(blockHeight: number, tipHeight: number | null): number | null {
  if (tipHeight === null) return null;
  return Math.max(1, tipHeight - blockHeight + 1);
}

/**
 * Render-ready shape for the transaction detail page. Every field is a value
 * the UI paints directly, so web and mobile share the same derivation.
 */
export function createBtcTxDetailView(
  tx: BtcTransaction,
  watchedAddresses: readonly string[],
  tipHeight: number | null
): BtcTxDetailView {
  const watched = new Set(watchedAddresses);
  const netEffect = computeBtcNetEffect(tx, watched);

  const inputs = tx.inputs.map((input, i) => {
    const isMine = input.address !== null && watched.has(input.address);
    if (input.isCoinbase) {
      return {
        key: `in-${i}`,
        label: 'Coinbase (newly minted)',
        isAddress: false,
        amountText: null,
        scriptType: null,
        isMine,
      };
    }
    return {
      key: `in-${i}`,
      label: input.address ?? scriptLabel(input.scriptType ?? ''),
      isAddress: input.address !== null,
      amountText: input.value === null ? null : formatSats(input.value),
      scriptType: input.scriptType,
      isMine,
    };
  });

  const outputs = tx.outputs.map((output) => ({
    key: `out-${output.index}`,
    label: output.address ?? scriptLabel(output.scriptType),
    isAddress: output.address !== null,
    amountText: formatSats(output.value),
    scriptType: output.scriptType,
    isMine: output.address !== null && watched.has(output.address),
  }));

  const totalOut = tx.outputs.reduce((sum, o) => sum + o.value, 0);

  const status: BtcTxStatusView = tx.status.confirmed
    ? {
        confirmed: true,
        blockHeight: tx.status.blockHeight,
        blockTimeText: formatUtcDateTime(tx.status.blockTime),
        confirmations: confirmationsFor(tx.status.blockHeight, tipHeight),
      }
    : { confirmed: false };

  const net = netEffect.net;
  const sign = net === null || net === 0 ? '' : net > 0 ? '+' : '-';

  return {
    txid: tx.txid,
    status,
    feeText: formatSats(tx.fee),
    feeSats: tx.fee,
    feeRateText: tx.feeRate.toFixed(2),
    vsize: tx.vsize,
    weight: tx.weight,
    size: tx.size,
    inputs,
    outputs,
    totalOutText: formatSats(totalOut),
    netEffect,
    netEffectText:
      net === null || netEffect.direction === 'none' ? null : `${sign}${formatSats(Math.abs(net))}`,
    flags: tx.flags,
  };
}
