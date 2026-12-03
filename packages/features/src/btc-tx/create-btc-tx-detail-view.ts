import type { BtcTransaction } from '@stackr/models';
import { formatBaseUnits } from '@stackr/services';

const BTC_DECIMALS = 8;

export type NetEffectDirection = 'incoming' | 'outgoing' | 'self' | 'none';

export interface BtcNetEffect {
  /** Sats the watched addresses spent as inputs. */
  spent: number;
  /** Sats the watched addresses received as outputs (change included). */
  received: number;
  /** received - spent. Negative when the wallet paid out. */
  net: number;
  /**
   * `incoming`: net gain. `outgoing`: net loss. `self`: watched addresses on
   * both sides and every output pays a watched address, so only the fee left
   * the wallet. `none`: no watched address is involved.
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
  watched: ReadonlySet<string>,
): BtcNetEffect {
  const spent = tx.inputs
    .filter(i => i.address !== null && watched.has(i.address))
    .reduce((sum, i) => sum + (i.value ?? 0), 0);
  const received = tx.outputs
    .filter(o => o.address !== null && watched.has(o.address))
    .reduce((sum, o) => sum + o.value, 0);
  const net = received - spent;

  let direction: NetEffectDirection = 'none';
  if (spent > 0 || received > 0) {
    const allOutputsWatched = tx.outputs.every(o => o.address !== null && watched.has(o.address));
    if (spent > 0 && allOutputsWatched) direction = 'self';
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
      blockTime: string;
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
  /** Signed BTC string, e.g. "+0.00057300" or "-0.01000300". Null when no watched address is involved. */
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
  tipHeight: number | null,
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

  const outputs = tx.outputs.map(output => ({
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
        blockTime: tx.status.blockTime,
        confirmations: confirmationsFor(tx.status.blockHeight, tipHeight),
      }
    : { confirmed: false };

  let sign = '';
  if (netEffect.net > 0) sign = '+';
  if (netEffect.net < 0) sign = '-';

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
      netEffect.direction === 'none' ? null : `${sign}${formatSats(Math.abs(netEffect.net))}`,
    flags: tx.flags,
  };
}
