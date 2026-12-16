import { validateAddress } from '@stackr/models';
import {
  broadcastBtcTx,
  broadcastStxTx,
  fetchBtcFeeRates,
  fetchBtcUtxos,
  fetchStxAccountNonce,
  fetchStxTransferFeeRate,
  selectBtcUtxos,
} from '@stackr/services';
import { buildUnsignedBtcPsbt, buildUnsignedStxTransfer } from '@stackr/signer';

import type { Signer } from './contracts/signer';

export type SendChain = 'btc' | 'stx';
export type FeeTier = 'slow' | 'medium' | 'fast';

/**
 * Exact decimal-string to base-unit BigInt parser (no float precision loss).
 * `decimals = 8` for BTC (satoshis), `decimals = 6` for STX (microSTX).
 */
export function parseDecimalToBaseUnits(input: string, decimals: number): bigint | null {
  const trimmed = input.trim();
  if (!/^\d+(\.\d+)?$/.test(trimmed)) return null;
  const [whole = '0', frac = ''] = trimmed.split('.');
  if (frac.length > decimals) return null;
  const paddedFrac = frac.padEnd(decimals, '0');
  const combined = `${whole}${paddedFrac}`.replace(/^0+(?=\d)/, '');
  const value = BigInt(combined);
  return value > 0n ? value : null;
}

export function formatBaseUnitsShort(amount: bigint, decimals: number): string {
  const divisor = 10n ** BigInt(decimals);
  const whole = amount / divisor;
  const frac = (amount % divisor).toString().padStart(decimals, '0').replace(/0+$/, '');
  return frac === '' ? whole.toString() : `${whole.toString()}.${frac}`;
}

export function validateSendInput(params: {
  chain: SendChain;
  recipient: string;
  amountText: string;
}): { ok: true; recipient: string; baseUnits: bigint } | { ok: false; error: string } {
  const recipient = params.recipient.trim();
  if (recipient === '') {
    return { ok: false, error: 'Enter a recipient address.' };
  }
  const addrCheck = validateAddress(params.chain, recipient);
  if (!addrCheck.valid) {
    return {
      ok: false,
      error: addrCheck.error ?? `Invalid ${params.chain.toUpperCase()} recipient address.`,
    };
  }
  const decimals = params.chain === 'btc' ? 8 : 6;
  const baseUnits = parseDecimalToBaseUnits(params.amountText, decimals);
  if (baseUnits === null) {
    return {
      ok: false,
      error: `Enter a positive amount (up to ${decimals} decimal places).`,
    };
  }
  return { ok: true, recipient, baseUnits };
}

export interface SendTxOutcome {
  chain: SendChain;
  txid: string;
  feeDisplay: string;
}

/**
 * Thrown when signing succeeded and the broadcast HTTP call was attempted, but
 * no confirmation was returned (network drop, timeout, 5xx, or parse error).
 * The transaction may already be in the mempool, so callers must not blindly
 * build and sign a second transaction.
 */
export class BroadcastUncertainError extends Error {
  readonly chain: SendChain;
  readonly signedTransaction: string;

  constructor(chain: SendChain, signedTransaction: string, detail: string) {
    super(
      `Broadcast did not return confirmation (${detail}). The transaction may already be in the mempool; check your activity before sending again.`
    );
    this.name = 'BroadcastUncertainError';
    this.chain = chain;
    this.signedTransaction = signedTransaction;
  }
}

export async function executeBtcSend(params: {
  signer: Signer;
  recipient: string;
  amountSats: bigint;
  feeTier: FeeTier;
}): Promise<SendTxOutcome> {
  const account = await params.signer.getAccount('btc', 0);
  const [utxos, rates] = await Promise.all([fetchBtcUtxos(account.address), fetchBtcFeeRates()]);
  const feeRateSatPerVbyte = rates[params.feeTier];
  const selection = selectBtcUtxos({
    utxos,
    amountSats: params.amountSats,
    feeRateSatPerVbyte,
  });

  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: selection.inputs.map((u) => ({
      txid: u.txid,
      vout: u.vout,
      valueSats: u.valueSats,
    })),
    senderXOnlyPublicKeyHex: account.publicKey,
    recipientAddress: params.recipient,
    amountSats: params.amountSats,
    changeAddress: account.address,
    changeSats: selection.changeSats,
  });

  const signed = await params.signer.signTransaction('btc', 0, { psbtBase64 });
  if (signed.encoding !== 'hex') {
    throw new Error('Bitcoin PSBT was not finalized after signing');
  }
  let txid: string;
  try {
    const res = await broadcastBtcTx(signed.signedTransaction);
    txid = res.txid;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'network error';
    throw new BroadcastUncertainError('btc', signed.signedTransaction, detail);
  }
  return {
    chain: 'btc',
    txid,
    feeDisplay: `${formatBaseUnitsShort(selection.feeSats, 8)} BTC (${feeRateSatPerVbyte} sat/vB)`,
  };
}

export async function executeStxSend(params: {
  signer: Signer;
  recipient: string;
  amountMicroStx: bigint;
  memo?: string;
}): Promise<SendTxOutcome> {
  const account = await params.signer.getAccount('stx', 0);
  const [nonce, feeMicroStx] = await Promise.all([
    fetchStxAccountNonce(account.address),
    fetchStxTransferFeeRate(),
  ]);

  const { transactionHex } = await buildUnsignedStxTransfer({
    senderPublicKeyHex: account.publicKey,
    recipientAddress: params.recipient,
    amountMicroStx: params.amountMicroStx,
    feeMicroStx,
    nonce,
    memo: params.memo,
  });

  const signed = await params.signer.signTransaction('stx', 0, { transactionHex });
  if (signed.kind !== 'transaction') {
    throw new Error('Stacks signer did not return a serialized transaction');
  }
  let txid: string;
  try {
    const res = await broadcastStxTx(signed.signedTransaction);
    txid = res.txid;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'network error';
    throw new BroadcastUncertainError('stx', signed.signedTransaction, detail);
  }
  return {
    chain: 'stx',
    txid,
    feeDisplay: `${formatBaseUnitsShort(feeMicroStx, 6)} STX`,
  };
}
