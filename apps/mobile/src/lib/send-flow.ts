import {
  formatBaseUnitsShort,
  isSendChain,
  parseDecimalToBaseUnits,
  SEND_CHAINS,
  validateSendInput,
  type FeeTier,
  type SendChain,
} from '@stackr/features';
import { validateAddress } from '@stackr/models';
import {
  broadcastBtcTx,
  broadcastEthTx,
  broadcastSolTx,
  broadcastStxTx,
  broadcastSuiTx,
  buildSuiTransferTxBytes,
  classifyBtcUtxos,
  createOrdUtxoAssetIndexer,
  estimateSuiTransferFee,
  fetchBtcFeeRates,
  fetchBtcUtxos,
  fetchEthFeeData,
  fetchEthNonce,
  fetchSolLatestBlockhash,
  fetchStxAccountNonce,
  fetchStxTransferFeeRate,
  selectProtectedCoinTransferUtxos,
  selectVerifiedBtcUtxos,
  SOL_BASE_FEE_LAMPORTS,
  unconfiguredUtxoAssetIndexer,
  type BtcUtxo,
  type BtcUtxoAssetIndexer,
  type ClassifiedBtcUtxos,
} from '@stackr/services';
import {
  buildUnsignedBtcPsbt,
  buildUnsignedEthTransfer,
  buildUnsignedSolTransfer,
  buildUnsignedStxTransfer,
} from '@stackr/signer';

import type { Signer } from './contracts/signer';

/**
 * Resolve the mobile Bitcoin asset indexer. Uses a self-hosted `ord` endpoint
 * when `EXPO_PUBLIC_ORD_API_URL` is set; otherwise returns the fail-closed
 * unconfigured adapter so BTC sends never spend unverified coins.
 */
export function resolveMobileBtcAssetIndexer(): BtcUtxoAssetIndexer {
  const ordUrl = process.env.EXPO_PUBLIC_ORD_API_URL?.trim() ?? '';
  if (ordUrl !== '') {
    return createOrdUtxoAssetIndexer({ baseUrl: ordUrl });
  }
  return unconfiguredUtxoAssetIndexer;
}

export async function inspectBtcCoins(params: {
  address: string;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}): Promise<ClassifiedBtcUtxos> {
  const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
  const [utxos, indexResult] = await Promise.all([
    fetchBtcUtxos(params.address),
    indexer.fetchAddressUtxoAssets(params.address),
  ]);
  return classifyBtcUtxos({
    utxos,
    indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
  });
}

export {
  SEND_CHAINS,
  formatBaseUnitsShort,
  isSendChain,
  parseDecimalToBaseUnits,
  validateSendInput,
};
export type { FeeTier, SendChain };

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
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}): Promise<SendTxOutcome> {
  const account = await params.signer.getAccount('btc', 0);
  const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
  const [utxos, rates, indexResult] = await Promise.all([
    fetchBtcUtxos(account.address),
    fetchBtcFeeRates(),
    indexer.fetchAddressUtxoAssets(account.address),
  ]);
  const feeRateSatPerVbyte = rates[params.feeTier];
  const selection = selectVerifiedBtcUtxos({
    utxos,
    indexResult,
    amountSats: params.amountSats,
    feeRateSatPerVbyte,
    unprotectedAssetIds: params.unprotectedAssetIds,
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

/**
 * Move one protected coin (Ordinal or Rune UTXO) intact to another address,
 * placing it as Input 0 -> Output 0 with its exact satoshi value while paying
 * the entire network fee from separate verified cardinal coins.
 */
export async function executeProtectedCoinTransfer(params: {
  signer: Signer;
  protectedCoin: BtcUtxo;
  recipient: string;
  feeTier: FeeTier;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}): Promise<SendTxOutcome> {
  const recipientCheck = validateAddress('btc', params.recipient.trim());
  if (!recipientCheck.valid) {
    throw new Error(recipientCheck.error ?? 'Invalid BTC recipient address.');
  }

  const account = await params.signer.getAccount('btc', 0);
  const indexer = params.indexer ?? resolveMobileBtcAssetIndexer();
  const [utxos, rates, indexResult] = await Promise.all([
    fetchBtcUtxos(account.address),
    fetchBtcFeeRates(),
    indexer.fetchAddressUtxoAssets(account.address),
  ]);

  if (indexResult.status !== 'verified') {
    throw new Error(
      `Cannot move protected coin while asset verification is unavailable: ${indexResult.reason}`
    );
  }

  const targetOutpoint = `${params.protectedCoin.txid.toLowerCase()}:${params.protectedCoin.vout}`;
  const liveProtectedCoin = utxos.find(
    (u) => `${u.txid.toLowerCase()}:${u.vout}` === targetOutpoint
  );
  if (liveProtectedCoin === undefined) {
    throw new Error(
      `Selected protected coin ${targetOutpoint} is no longer unspent. Refresh and try again.`
    );
  }

  const classified = classifyBtcUtxos({
    utxos,
    indexResult,
    unprotectedAssetIds: params.unprotectedAssetIds,
  });

  const feeRateSatPerVbyte = rates[params.feeTier];
  const plan = selectProtectedCoinTransferUtxos({
    protectedCoin: liveProtectedCoin,
    cardinalUtxos: classified.cardinal,
    feeRateSatPerVbyte,
  });

  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: plan.inputs.map((u) => ({
      txid: u.txid,
      vout: u.vout,
      valueSats: u.valueSats,
    })),
    senderXOnlyPublicKeyHex: account.publicKey,
    recipientAddress: params.recipient.trim(),
    amountSats: plan.recipientAmountSats,
    changeAddress: account.address,
    changeSats: plan.changeSats,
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
    feeDisplay: `${formatBaseUnitsShort(plan.feeSats, 8)} BTC (${feeRateSatPerVbyte} sat/vB)`,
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

export interface ExecuteEthSendParams {
  signer: Signer;
  recipient: string;
  amountWei: bigint;
  accountIndex?: number;
}

export async function executeEthSend(params: ExecuteEthSendParams): Promise<SendTxOutcome> {
  const accountIndex = params.accountIndex ?? 0;
  const account = await params.signer.getAccount('eth', accountIndex);
  const [nonce, feeData] = await Promise.all([fetchEthNonce(account.address), fetchEthFeeData()]);

  const unsigned = buildUnsignedEthTransfer({
    nonce,
    recipientAddress: params.recipient,
    amountWei: params.amountWei,
    gasLimit: feeData.gasLimit,
    maxFeePerGasWei: feeData.maxFeePerGasWei,
    maxPriorityFeePerGasWei: feeData.maxPriorityFeePerGasWei,
  });

  const signed = await params.signer.signTransaction('eth', accountIndex, unsigned.payload);
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('Ethereum signer did not return a serialized hex transaction');
  }

  let txid: string;
  try {
    const res = await broadcastEthTx(signed.signedTransaction);
    txid = res.txid;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'network error';
    throw new BroadcastUncertainError('eth', signed.signedTransaction, detail);
  }

  return {
    chain: 'eth',
    txid,
    feeDisplay: `${formatBaseUnitsShort(feeData.estimatedFeeWei, 18)} ETH (max ${formatBaseUnitsShort(feeData.maxFeeWei, 18)} ETH)`,
  };
}

export interface ExecuteSolSendParams {
  signer: Signer;
  recipient: string;
  amountLamports: bigint;
  accountIndex?: number;
}

export async function executeSolSend(params: ExecuteSolSendParams): Promise<SendTxOutcome> {
  const accountIndex = params.accountIndex ?? 0;
  const account = await params.signer.getAccount('sol', accountIndex);
  const { blockhash } = await fetchSolLatestBlockhash();

  const { messageBase64 } = buildUnsignedSolTransfer({
    senderAddress: account.address,
    recipientAddress: params.recipient,
    amountLamports: params.amountLamports,
    recentBlockhash: blockhash,
  });

  const signed = await params.signer.signTransaction('sol', accountIndex, {
    messageBase64,
    serializeTransaction: true,
  });
  if (signed.kind !== 'transaction' || signed.encoding !== 'base64') {
    throw new Error('Solana signer did not return a serialized base64 transaction');
  }

  let txid: string;
  try {
    const res = await broadcastSolTx(signed.signedTransaction);
    txid = res.txid;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'network error';
    throw new BroadcastUncertainError('sol', signed.signedTransaction, detail);
  }

  return {
    chain: 'sol',
    txid,
    feeDisplay: `${formatBaseUnitsShort(SOL_BASE_FEE_LAMPORTS, 9)} SOL`,
  };
}

export interface ExecuteSuiSendParams {
  signer: Signer;
  recipient: string;
  amountMist: bigint;
  accountIndex?: number;
}

export async function executeSuiSend(params: ExecuteSuiSendParams): Promise<SendTxOutcome> {
  const accountIndex = params.accountIndex ?? 0;
  const account = await params.signer.getAccount('sui', accountIndex);
  const feeEstimate = await estimateSuiTransferFee();

  const { txBytesBase64 } = await buildSuiTransferTxBytes({
    sender: account.address,
    recipient: params.recipient,
    amountMist: params.amountMist,
    gasBudgetMist: feeEstimate.gasBudgetMist,
  });

  const signed = await params.signer.signTransaction('sui', accountIndex, { txBytesBase64 });
  if (signed.kind !== 'signature' || signed.encoding !== 'sui-base64') {
    throw new Error('Sui signer did not return a wallet-format signature');
  }

  let txid: string;
  try {
    const res = await broadcastSuiTx({
      txBytesBase64,
      signatureBase64: signed.signature,
    });
    txid = res.txid;
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'network error';
    throw new BroadcastUncertainError('sui', txBytesBase64, detail);
  }

  return {
    chain: 'sui',
    txid,
    feeDisplay: `~${formatBaseUnitsShort(feeEstimate.estimatedFeeMist, 9)} SUI`,
  };
}
