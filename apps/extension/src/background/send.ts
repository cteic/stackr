import { validateAddress } from '@stackr/models';
import {
  broadcastBtcTx,
  broadcastEthTx,
  broadcastSolTx,
  broadcastStxTx,
  broadcastSuiTx,
  buildSuiTransferTxBytes,
  classifyBtcUtxos,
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
} from '@stackr/services';
import {
  buildUnsignedBtcPsbt,
  buildUnsignedEthTransfer,
  buildUnsignedSolTransfer,
  buildUnsignedStxTransfer,
  type StackrSigner,
} from '@stackr/signer';

const BTC_DECIMALS = 8;
const STX_DECIMALS = 6;
const ETH_DECIMALS = 18;
const SOL_DECIMALS = 9;
const SUI_DECIMALS = 9;
const STX_MAX_MEMO_BYTES = 34;

export type BtcFeeTier = 'slow' | 'medium' | 'fast';

export interface ExtensionBtcSendParams {
  signer: StackrSigner;
  recipient: string;
  amountText: string;
  feeTier: BtcFeeTier;
  accountIndex?: number;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}

export interface ExtensionProtectedCoinTransferParams {
  signer: StackrSigner;
  protectedCoin: BtcUtxo;
  recipient: string;
  feeTier: BtcFeeTier;
  accountIndex?: number;
  indexer?: BtcUtxoAssetIndexer;
  unprotectedAssetIds?: ReadonlySet<string>;
}

export interface ExtensionBtcSendResult {
  txid: string;
  feeSats: string;
}

export interface ExtensionStxSendParams {
  signer: StackrSigner;
  recipient: string;
  amountText: string;
  memo?: string;
  accountIndex?: number;
}

export interface ExtensionStxSendResult {
  txid: string;
  feeMicroStx: string;
}

export interface ExtensionEthSendParams {
  signer: StackrSigner;
  recipient: string;
  amountText: string;
  accountIndex?: number;
}

export interface ExtensionEthSendResult {
  txid: string;
  estimatedFeeWei: string;
  maxFeeWei: string;
}

export interface ExtensionSolSendParams {
  signer: StackrSigner;
  recipient: string;
  amountText: string;
  accountIndex?: number;
}

export interface ExtensionSolSendResult {
  txid: string;
  feeLamports: string;
}

export interface ExtensionSuiSendParams {
  signer: StackrSigner;
  recipient: string;
  amountText: string;
  accountIndex?: number;
}

export interface ExtensionSuiSendResult {
  txid: string;
  estimatedFeeMist: string;
}

/**
 * Parse a plain base-10 decimal string into integer base units using exact
 * BigInt arithmetic. Rejects negative numbers, scientific notation, invalid
 * syntax, and inputs exceeding `decimals` fractional digits.
 */
export function parseDecimalBaseUnits(text: string, decimals: number): bigint | null {
  if (!Number.isInteger(decimals) || decimals < 0) {
    return null;
  }

  const trimmed = text.trim();
  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(trimmed)) {
    return null;
  }

  const [wholePart = '', fracPart = ''] = trimmed.split('.');
  if (fracPart.length > decimals) {
    return null;
  }

  const scale = 10n ** BigInt(decimals);
  const whole = wholePart.length > 0 ? BigInt(wholePart) : 0n;
  const paddedFrac = decimals > 0 ? fracPart.padEnd(decimals, '0') : '';
  const frac = paddedFrac.length > 0 ? BigInt(paddedFrac) : 0n;

  return whole * scale + frac;
}

export async function executeExtensionBtcSend(
  params: ExtensionBtcSendParams
): Promise<ExtensionBtcSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('btc', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid BTC recipient address');
  }

  const amountSats = parseDecimalBaseUnits(params.amountText, BTC_DECIMALS);
  if (amountSats === null || amountSats <= 0n) {
    throw new Error('Enter a valid positive BTC amount (up to 8 decimal places)');
  }

  if (params.feeTier !== 'slow' && params.feeTier !== 'medium' && params.feeTier !== 'fast') {
    throw new Error('Invalid BTC fee tier');
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('btc', accountIndex);
  const indexer = params.indexer ?? unconfiguredUtxoAssetIndexer;

  const [utxos, feeRates, indexResult] = await Promise.all([
    fetchBtcUtxos(senderAccount.address),
    fetchBtcFeeRates(),
    indexer.fetchAddressUtxoAssets(senderAccount.address),
  ]);

  const selection = selectVerifiedBtcUtxos({
    utxos,
    indexResult,
    amountSats,
    feeRateSatPerVbyte: feeRates[params.feeTier],
    unprotectedAssetIds: params.unprotectedAssetIds,
  });

  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: selection.inputs.map((utxo) => ({
      txid: utxo.txid,
      vout: utxo.vout,
      valueSats: utxo.valueSats,
    })),
    senderXOnlyPublicKeyHex: senderAccount.publicKey,
    recipientAddress: recipient,
    amountSats,
    changeAddress: senderAccount.address,
    changeSats: selection.changeSats,
  });

  const signed = await params.signer.signTransaction('btc', accountIndex, { psbtBase64 });
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('BTC transaction could not be finalized for broadcast');
  }

  const { txid } = await broadcastBtcTx(signed.signedTransaction);
  return {
    txid,
    feeSats: selection.feeSats.toString(),
  };
}

export async function executeExtensionProtectedCoinTransfer(
  params: ExtensionProtectedCoinTransferParams
): Promise<ExtensionBtcSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('btc', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid BTC recipient address');
  }

  if (params.feeTier !== 'slow' && params.feeTier !== 'medium' && params.feeTier !== 'fast') {
    throw new Error('Invalid BTC fee tier');
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('btc', accountIndex);
  const indexer = params.indexer ?? unconfiguredUtxoAssetIndexer;

  const [utxos, feeRates, indexResult] = await Promise.all([
    fetchBtcUtxos(senderAccount.address),
    fetchBtcFeeRates(),
    indexer.fetchAddressUtxoAssets(senderAccount.address),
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

  const plan = selectProtectedCoinTransferUtxos({
    protectedCoin: liveProtectedCoin,
    cardinalUtxos: classified.cardinal,
    feeRateSatPerVbyte: feeRates[params.feeTier],
  });

  const { psbtBase64 } = buildUnsignedBtcPsbt({
    inputs: plan.inputs.map((utxo) => ({
      txid: utxo.txid,
      vout: utxo.vout,
      valueSats: utxo.valueSats,
    })),
    senderXOnlyPublicKeyHex: senderAccount.publicKey,
    recipientAddress: recipient,
    amountSats: plan.recipientAmountSats,
    changeAddress: senderAccount.address,
    changeSats: plan.changeSats,
  });

  const signed = await params.signer.signTransaction('btc', accountIndex, { psbtBase64 });
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('BTC transaction could not be finalized for broadcast');
  }

  const { txid } = await broadcastBtcTx(signed.signedTransaction);
  return {
    txid,
    feeSats: plan.feeSats.toString(),
  };
}

export async function executeExtensionStxSend(
  params: ExtensionStxSendParams
): Promise<ExtensionStxSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('stx', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid STX recipient address');
  }

  const amountMicroStx = parseDecimalBaseUnits(params.amountText, STX_DECIMALS);
  if (amountMicroStx === null || amountMicroStx <= 0n) {
    throw new Error('Enter a valid positive STX amount (up to 6 decimal places)');
  }

  const memo = params.memo?.trim() ?? '';
  if (new TextEncoder().encode(memo).length > STX_MAX_MEMO_BYTES) {
    throw new Error(`STX memo must be ${STX_MAX_MEMO_BYTES} bytes or fewer`);
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('stx', accountIndex);

  const [nonce, feeMicroStx] = await Promise.all([
    fetchStxAccountNonce(senderAccount.address),
    fetchStxTransferFeeRate(),
  ]);

  const { transactionHex } = await buildUnsignedStxTransfer({
    senderPublicKeyHex: senderAccount.publicKey,
    recipientAddress: recipient,
    amountMicroStx,
    feeMicroStx,
    nonce,
    memo: memo.length > 0 ? memo : undefined,
  });

  const signed = await params.signer.signTransaction('stx', accountIndex, { transactionHex });
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('STX transaction signing returned unexpected encoding');
  }

  const { txid } = await broadcastStxTx(signed.signedTransaction);
  return {
    txid,
    feeMicroStx: feeMicroStx.toString(),
  };
}

export async function executeExtensionEthSend(
  params: ExtensionEthSendParams
): Promise<ExtensionEthSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('eth', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid ETH recipient address');
  }

  const amountWei = parseDecimalBaseUnits(params.amountText, ETH_DECIMALS);
  if (amountWei === null || amountWei <= 0n) {
    throw new Error('Enter a valid positive ETH amount (up to 18 decimal places)');
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('eth', accountIndex);
  const [nonce, feeData] = await Promise.all([
    fetchEthNonce(senderAccount.address),
    fetchEthFeeData(),
  ]);

  const unsigned = buildUnsignedEthTransfer({
    nonce,
    recipientAddress: recipient,
    amountWei,
    gasLimit: feeData.gasLimit,
    maxFeePerGasWei: feeData.maxFeePerGasWei,
    maxPriorityFeePerGasWei: feeData.maxPriorityFeePerGasWei,
  });

  const signed = await params.signer.signTransaction('eth', accountIndex, unsigned.payload);
  if (signed.kind !== 'transaction' || signed.encoding !== 'hex') {
    throw new Error('ETH transaction signing returned unexpected encoding');
  }

  const { txid } = await broadcastEthTx(signed.signedTransaction);
  return {
    txid,
    estimatedFeeWei: feeData.estimatedFeeWei.toString(),
    maxFeeWei: feeData.maxFeeWei.toString(),
  };
}

export async function executeExtensionSolSend(
  params: ExtensionSolSendParams
): Promise<ExtensionSolSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('sol', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid SOL recipient address');
  }

  const amountLamports = parseDecimalBaseUnits(params.amountText, SOL_DECIMALS);
  if (amountLamports === null || amountLamports <= 0n) {
    throw new Error('Enter a valid positive SOL amount (up to 9 decimal places)');
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('sol', accountIndex);
  const { blockhash } = await fetchSolLatestBlockhash();

  const { messageBase64 } = buildUnsignedSolTransfer({
    senderAddress: senderAccount.address,
    recipientAddress: recipient,
    amountLamports,
    recentBlockhash: blockhash,
  });

  const signed = await params.signer.signTransaction('sol', accountIndex, {
    messageBase64,
    serializeTransaction: true,
  });
  if (signed.kind !== 'transaction' || signed.encoding !== 'base64') {
    throw new Error('SOL transaction signing returned unexpected encoding');
  }

  const { txid } = await broadcastSolTx(signed.signedTransaction);
  return {
    txid,
    feeLamports: SOL_BASE_FEE_LAMPORTS.toString(),
  };
}

export async function executeExtensionSuiSend(
  params: ExtensionSuiSendParams
): Promise<ExtensionSuiSendResult> {
  const recipient = params.recipient.trim();
  const validation = validateAddress('sui', recipient);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid SUI recipient address');
  }

  const amountMist = parseDecimalBaseUnits(params.amountText, SUI_DECIMALS);
  if (amountMist === null || amountMist <= 0n) {
    throw new Error('Enter a valid positive SUI amount (up to 9 decimal places)');
  }

  const accountIndex = params.accountIndex ?? 0;
  const senderAccount = await params.signer.getAccount('sui', accountIndex);
  const feeEstimate = await estimateSuiTransferFee();

  const { txBytesBase64 } = await buildSuiTransferTxBytes({
    sender: senderAccount.address,
    recipient,
    amountMist,
    gasBudgetMist: feeEstimate.gasBudgetMist,
  });

  const signed = await params.signer.signTransaction('sui', accountIndex, { txBytesBase64 });
  if (signed.kind !== 'signature' || signed.encoding !== 'sui-base64') {
    throw new Error('SUI transaction signing returned unexpected encoding');
  }

  const { txid } = await broadcastSuiTx({
    txBytesBase64,
    signatureBase64: signed.signature,
  });
  return {
    txid,
    estimatedFeeMist: feeEstimate.estimatedFeeMist.toString(),
  };
}
