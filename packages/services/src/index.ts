import type { Balance, Chain, TokenPosition } from '@stackr/models';

import { btcBalanceAdapter } from './btc.js';
import { ethBalanceAdapter } from './eth.js';
import { aaveHealthAdapter } from './health/aave.js';
import { arkadikoHealthAdapter } from './health/arkadiko.js';
import { graniteHealthAdapter } from './health/granite.js';
import { hyperliquidHealthAdapter } from './health/hyperliquid.js';
import { kaminoHealthAdapter } from './health/kamino.js';
import { zestHealthAdapter } from './health/zest.js';
import { ordinalsNftAdapter } from './nft/ordinals.js';
import { stacksNftAdapter } from './nft/stacks.js';
import type { BalanceAdapter, HealthAdapter, NftAdapter, TokenPositionAdapter } from './ports.js';
import { solTokenPositionAdapter } from './sol-tokens.js';
import { solBalanceAdapter } from './sol.js';
import { stxBalanceAdapter } from './stx.js';
import { suiBalanceAdapter } from './sui.js';

// Provider ports (the contracts the app depends on) and the concrete adapters.
export type {
  BalanceAdapter,
  PriceAdapter,
  CandleAdapter,
  TransactionAdapter,
  StockAdapter,
  TokenPositionAdapter,
  OrderBookAdapter,
  HealthAdapter,
  NftAdapter,
} from './ports.js';

export { fetchBtcBalance, btcBalanceAdapter } from './btc.js';
export { fetchStxBalance, lookupStacksBnsName, stxBalanceAdapter } from './stx.js';
export { fetchEthBalance, ethBalanceAdapter } from './eth.js';
export { fetchSolBalance, solBalanceAdapter } from './sol.js';
export {
  fetchSolTokenPositions,
  normalizeSolTokenPositions,
  solTokenPositionAdapter,
} from './sol-tokens.js';
export {
  SOL_TOKEN_REGISTRY,
  resolveTokenMeta,
  truncateMint,
  type SolTokenMeta,
} from './sol-token-registry.js';
export { fetchSuiBalance, suiBalanceAdapter } from './sui.js';
export {
  fetchPrices,
  fetchPriceHistory,
  normalizeCoinGeckoPrices,
  normalizeMarketChart,
  coinGeckoPriceAdapter,
} from './prices.js';
export {
  fetchOhlc,
  normalizeKrakenOhlc,
  parseKrakenOhlc,
  krakenCandleAdapter,
  type KrakenOhlcRow,
} from './ohlc.js';
export {
  KRAKEN_TOKENIZED_ASSETS,
  getKrakenTokenizedAsset,
  isKrakenTokenizedSymbol,
  resolveKrakenTokenizedAsset,
  searchKrakenTokenizedAssets,
  parseKrakenTokenizedTickers,
  fetchKrakenTokenizedQuotes,
  fetchKrakenTokenizedOhlc,
  fetchKrakenTokenizedPriceHistory,
  type KrakenTokenizedAsset,
  type KrakenTokenizedCategory,
} from './kraken-xstocks.js';
export {
  HYPERLIQUID_INFO_URL,
  HYPERLIQUID_EXCHANGE_URL,
  HYPERLIQUID_WS_URL,
  HYPERLIQUID_MIN_ORDER_NOTIONAL_USD,
  HYPERLIQUID_PERP_MAX_PRICE_DECIMALS,
  fetchHyperliquidMarkets,
  fetchHyperliquidCandles,
  fetchHyperliquidOrderBook,
  fetchHyperliquidAccount,
  fetchHyperliquidMaxBuilderFee,
  fetchHyperliquidOpenOrders,
  formatHyperliquidDecimal,
  formatHyperliquidPrice,
  formatHyperliquidSize,
  hyperliquidPriceDecimals,
  buildHyperliquidLimitOrderAction,
  buildHyperliquidCancelAction,
  type HyperliquidCandleInterval,
  type HyperliquidTimeInForce,
  type HyperliquidMarket,
  type HyperliquidOrderBookLevel,
  type HyperliquidOrderBook,
  type HyperliquidPosition,
  type HyperliquidAccountState,
  type HyperliquidOpenOrder,
  type HyperliquidLimitOrderInput,
  type HyperliquidMarketKind,
  type HyperliquidBuilderConfig,
  type HyperliquidLimitOrderAction,
  type HyperliquidCancelAction,
} from './hyperliquid.js';
export {
  HYPERLIQUID_TESTNET_EXCHANGE_URL,
  encodeMsgpack,
  computeHyperliquidActionHash,
  buildHyperliquidPhantomAgentTypedData,
  buildHyperliquidApproveBuilderFeeTypedData,
  splitEvmSignature,
  submitHyperliquidExchangeAction,
  submitHyperliquidApproveBuilderFee,
  type HyperliquidL1Action,
  type HyperliquidSplitSignature,
  type HyperliquidAgentTypedData,
  type HyperliquidApproveBuilderFeeTypedData,
  type HyperliquidExchangeResult,
} from './hyperliquid-signing.js';
export {
  BTC_DUST_THRESHOLD_SATS,
  BTC_HELD_BACK_MAX_SATS,
  fetchBtcUtxos,
  fetchBtcFeeRates,
  estimateTaprootVbytes,
  selectBtcUtxos,
  broadcastBtcTx,
  broadcastBtcTxOutcome,
  rebroadcastBtcTxOutcome,
  type BtcUtxo,
  type BtcFeeRates,
  type SelectBtcUtxosParams,
  type BtcUtxoSelection,
} from './btc-send.js';
export {
  BtcAssetVerificationError,
  ORDINALS_UTXOS_PROXY_PATH,
  classifyBtcUtxos,
  createOrdUtxoAssetIndexer,
  createProxyUtxoAssetIndexer,
  createXverseUtxoAssetIndexer,
  formatOutpoint,
  isCoinFullyUnprotected,
  makeRuneAssetId,
  selectProtectedCoinTransferUtxos,
  selectVerifiedBtcUtxos,
  unconfiguredUtxoAssetIndexer,
  type BtcCoinAsset,
  type BtcUtxoAssetIndexer,
  type ClassifiedBtcUtxos,
  type IndexedUtxoAssets,
  type ProtectedBtcCoin,
  type ProtectedCoinTransferSelection,
  type UtxoIndexResult,
} from './btc-utxo-protection.js';
export {
  BTC_HEURISTIC_PROTECTION_NOTICE,
  BTC_MAX_FEE_RATE_SAT_PER_VBYTE,
  BTC_MAX_FEE_SHARE_BPS,
  BTC_P2TR_DUST_SATS,
  BtcFeeGuardError,
  btcRecipientDustLimitSats,
  classifyBtcUtxosBySizeRule,
  classifyBtcUtxosForSend,
  btcMaxSpendableCoins,
  planBtcSendFromQuote,
  quoteBtcMaxSend,
  quoteBtcSend,
  resolveBtcProtectionMode,
  type BtcProtectionMode,
  type BtcSendPlan,
  type BtcSendQuote,
} from './btc-send-quote.js';
export {
  STX_MIN_TRANSFER_FEE_MICRO_STX,
  fetchStxAccountNonce,
  fetchStxTransferFeeRate,
  assertStxTransferFee,
  quoteStxSend,
  fetchStxSpendableMicroStx,
  fetchStxHasPendingOutgoing,
  quoteStxMaxSend,
  STX_MAX_PENDING_MESSAGE,
  STX_MAX_FEE_SHARE_BPS,
  STX_MAX_TRANSFER_FEE_MICRO_STX,
  type StxSendQuote,
  broadcastStxTx,
  broadcastStxTxOutcome,
  rebroadcastStxTxOutcome,
} from './stx-send.js';
export {
  ETH_DEFAULT_PRIORITY_FEE_WEI,
  ETH_MAINNET_CHAIN_ID,
  ETH_TRANSFER_GAS_LIMIT,
  broadcastEthTx,
  broadcastEthTxOutcome,
  rebroadcastEthTxOutcome,
  fetchEthFeeData,
  fetchEthNonce,
  assertEthChainId,
  estimateEthTransferGas,
  EthFeeAboveQuoteError,
  ETH_FEE_QUOTE_TOLERANCE_BPS,
  ETH_GAS_ESTIMATE_MARGIN_BPS,
  ETH_MAX_TRANSFER_GAS_LIMIT,
  fetchEthChainId,
  prepareEthSendFromQuote,
  quoteEthSend,
  fetchEthBalanceWei,
  hasPendingEthTransaction,
  quoteEthMaxSend,
  ETH_MAX_GAS_ROUNDS,
  ETH_MAX_GAS_UNSETTLED_MESSAGE,
  ETH_MAX_PENDING_MESSAGE,
  type EthSendQuote,
  type EthSignableFeeParams,
  type EthFeeData,
} from './eth-send.js';
export {
  SOL_BASE_FEE_LAMPORTS,
  broadcastSolTx,
  broadcastSolTxOutcome,
  rebroadcastSolTxOutcome,
  solSignatureOf,
  fetchSolLatestBlockhash,
  fetchSolRentExemptMinimum,
  cachedSolRentExemptMinimum,
  resetSolRentExemptMinimumCache,
  SOL_RENT_EXEMPT_FALLBACK_LAMPORTS,
  type SolBlockhashInfo,
} from './sol-send.js';
export {
  SUI_DEFAULT_GAS_BUDGET_MIST,
  SUI_MIN_TRANSFER_FEE_MIST,
  SUI_PUBLIC_RPC_URL,
  broadcastSuiTx,
  broadcastSuiTxOutcome,
  rebroadcastSuiTxOutcome,
  fetchSuiReferenceGasPrice,
  SUI_GRAPHQL_URL,
  buildSuiTransferTxBytes,
  estimateSuiTransferFee,
  quoteSuiTransferFee,
  suiFeeFromGasSummary,
  suiTransferBudgetFloor,
  SUI_TRANSFER_STORAGE_COST_MIST,
  SUI_DRY_RUN_GAS_MARGIN_BPS,
  fetchSuiGasCoins,
  type SuiGasSummary,
  type SuiTransferQuote,
  type SuiDryRunFallbackReason,
  type BroadcastSuiTxParams,
  type BuildSuiTransferParams,
  type BuiltSuiTransfer,
  type SuiCoinObject,
  type SuiFeeEstimate,
} from './sui-send.js';
export { fetchGoldPrice, normalizeGoldPrice, type GoldPrice } from './gold.js';
export { ETH_PROXY_PATH, ethPublicRpcUrl, resolveEthRpcUrl } from './eth-rpc.js';
export {
  SOLANA_PROXY_PATH,
  SOL_NETWORK_BUSY_MESSAGE,
  checkSolanaRpcUrl,
  configureSolanaRpcUrl,
  type SolanaRpcUrlCheck,
  solanaPublicRpcUrl,
  resolveSolanaRpcUrl,
} from './sol-rpc.js';
export {
  ETH_MAX_SEND_NOTE,
  SOL_EMPTIES_ACCOUNT_NOTICE,
  solEmptiesAccountNotice,
  SOL_MAX_SEND_NOTE,
  SUI_MAX_SEND_NOTE,
  btcNoChangeFeeSats,
  maxBtcSend,
  maxEthSend,
  maxSendAfterFee,
  maxSolSend,
  maxStxSend,
  maxSuiSend,
  solRentProblem,
  type MaxSendResult,
  type SolRentProblem,
} from './max-send.js';
export {
  BTC_HISTORY_PROXY_PATH,
  btcHistoryPublicUrl,
  resolveBtcHistoryUrl,
} from './btc-history-config.js';
export {
  BTC_HISTORY_DAILY_WINDOW_MS,
  appendDailyCloses,
  topUpBtcLongHistory,
  type ToppedUpBtcHistory,
  fetchBtcLongHistory,
  buildBtcLongHistory,
  normalizeBlockchainInfoChart,
  thinToWeekly,
} from './btc-long-history.js';
export {
  ETHERSCAN_PROXY_PATH,
  etherscanPublicBase,
  resolveEtherscanBase,
} from './etherscan-config.js';
export { STOCKS_PROXY_PATH, stocksPublicBase, resolveStocksBase } from './stocks-config.js';
export { assertValidAddress } from './address-guard.js';
export { parseOrThrow } from './validate.js';
export {
  ServiceException,
  isServiceException,
  isRateLimited,
  type ServiceError,
} from './service-error.js';
export { safeFetch } from './fetch-wrapper.js';
export { formatBaseUnits } from './base-units.js';
export {
  formatFiat,
  formatUsd,
  formatCrypto,
  formatCoinAmount,
  formatChange,
  formatUtcDate,
  formatUtcDateTime,
  maskFiat,
} from './format.js';
export {
  serializeOrderBook,
  generateMockOrderBook,
  createKrakenOrderBookWs,
  createBookState,
  applyBookFrame,
  bookStateToLadders,
  orderBookAdapter,
  type KrakenWebSocketMessage,
  type KrakenBookLevel,
  type BookState,
} from './orderbook.js';
export {
  parseTickerFrame,
  createKrakenTickerWs,
  type Tick,
  type KrakenTickerMessage,
} from './ticker.js';
export {
  fetchTransactions,
  transactionAdapter,
  normalizeBtcTransactions,
  normalizeEthTransactions,
  normalizeStxTransactions,
  normalizeSolTransactions,
  normalizeSuiTransactions,
} from './transactions.js';
export { getExplorerUrl } from './explorers.js';
export {
  fetchBtcTransaction,
  fetchBtcTipHeight,
  normalizeBtcTransaction,
  getMempoolTxUrl,
  type EsploraTx,
} from './btc-transaction.js';
export {
  searchStocks,
  fetchStockQuote,
  fetchStockQuotes,
  fetchStockPriceHistory,
  parseDailyCloses,
  alphaVantageStockAdapter,
  type StockSearchResult,
  type StockQuote,
} from './stocks.js';

export {
  fetchAavePosition,
  normalizeAaveAccountData,
  aaveHealthAdapter,
  type AaveAccountData,
} from './health/aave.js';
export {
  fetchKaminoPosition,
  normalizeKaminoObligations,
  kaminoHealthAdapter,
  type KaminoObligation,
} from './health/kamino.js';
export { fetchZestPosition, normalizeZestGlobalData, zestHealthAdapter } from './health/zest.js';
export { fetchZestV2Position, type ZestV2Position } from './health/zest-v2.js';
export {
  fetchArkadikoPosition,
  normalizeArkadikoVaults,
  arkadikoRatioBps,
  arkadikoHealthAdapter,
  type ArkadikoVaultInputs,
} from './health/arkadiko.js';
export {
  fetchGranitePosition,
  normalizeGranitePosition,
  graniteHealthAdapter,
  type GranitePositionInputs,
} from './health/granite.js';
export {
  fetchHyperliquidPosition,
  normalizeHyperliquidAccount,
  hyperliquidHealthAdapter,
} from './health/hyperliquid.js';

export { toIpfsGatewayUrl, DEFAULT_IPFS_GATEWAY } from './nft/ipfs-url.js';
export {
  detectContentType,
  contentTypeFromExtension,
  SUPPORTED_NFT_CONTENT_TYPES,
} from './nft/content-type.js';
export {
  fetchStacksNfts,
  buildStacksNftAsset,
  parseAssetIdentifier,
  tokenIdFromRepr,
  normalizeStxFloor,
  parseHiroMetadata,
  parseGammaMetadata,
  mergeTokenMetadata,
  stacksNftAdapter,
  type StacksNftDeps,
} from './nft/stacks.js';
export {
  fetchOrdinals,
  isNftSourceUnavailableError,
  isOrdinalInscriptionId,
  NftSourceUnavailableError,
  isTextPreviewContentType,
  ordinalsNftAdapter,
  ORDINALS_MAX_PAGES,
  ORDINALS_PAGE_LIMIT,
  ORDINALS_PROXY_PATH,
} from './nft/ordinals.js';

/**
 * All NFT adapters, one per chain × protocol. The `useNftHoldings` hook fans
 * out across these (filtered to the adapters whose chain it has addresses for)
 * and concatenates the results. Ships Stacks SIP-9 and Bitcoin Ordinals;
 * the EVM (Alchemy), Bitcoin runes/stamps and Solana (Helius) adapters register
 * here in later phases of #93.
 */
export const nftAdapters: readonly NftAdapter[] = [stacksNftAdapter, ordinalsNftAdapter];

/**
 * All liquidation-health adapters, one per protocol. The `useHealthPositions`
 * hook fans out across these (filtered to the adapters whose chain it has
 * addresses for) and merges the non-null results. Ships Aave v3 (EVM), Kamino
 * (SOL) and the Stacks moat — Zest, Granite and Arkadiko (STX).
 */
export const healthAdapters: readonly HealthAdapter[] = [
  aaveHealthAdapter,
  hyperliquidHealthAdapter,
  kaminoHealthAdapter,
  zestHealthAdapter,
  graniteHealthAdapter,
  arkadikoHealthAdapter,
];

/**
 * Registry of per-chain balance adapters, keyed by chain. Replaces the old
 * hand-written `switch` with a single lookup; `satisfies` guarantees at
 * compile time that every `Chain` has exactly one adapter, so adding a chain
 * is a type error until its adapter is registered here.
 */
const balanceAdapters = {
  btc: btcBalanceAdapter,
  stx: stxBalanceAdapter,
  eth: ethBalanceAdapter,
  sol: solBalanceAdapter,
  sui: suiBalanceAdapter,
} satisfies Record<Chain, BalanceAdapter>;

export async function fetchBalance(chain: Chain, address: string): Promise<Balance> {
  // The ETH adapter's Etherscan key is now app-owned and applied server-side by
  // the `/api/etherscan` proxy, so no per-call key is threaded through.
  return balanceAdapters[chain].fetchBalance(address);
}

/**
 * Token-position adapters, keyed by chain. Partial on purpose: Solana is the
 * only chain with a token adapter today, and `tokenPositionChains` is the
 * runtime guard callers use before dispatching. When the ERC-20 adapter lands
 * it is one entry here and nothing else.
 */
const tokenPositionAdapters: Partial<Record<Chain, TokenPositionAdapter>> = {
  sol: solTokenPositionAdapter,
};

/** Whether token positions can be read for a chain at all. */
export function supportsTokenPositions(chain: Chain): boolean {
  return tokenPositionAdapters[chain] !== undefined;
}

/**
 * Fungible token positions for an address. Chains with no adapter resolve to
 * `[]` rather than throwing: "this chain has no token layer we read" and "this
 * account holds no tokens" are the same empty state to a caller.
 */
export async function fetchTokenPositions(chain: Chain, address: string): Promise<TokenPosition[]> {
  const adapter = tokenPositionAdapters[chain];
  if (!adapter) return [];
  return adapter.fetchTokenPositions(address);
}
export {
  BROADCAST_TIMEOUT_MS,
  BroadcastOutcomeError,
  isBroadcastOutcomeError,
  REBROADCAST_CHECK_ACTIVITY,
  type BroadcastOutcome,
  type RebroadcastOutcome,
} from './broadcast-outcome.js';
export { btcTxidFromRawHex } from './btc-txid.js';
export {
  decodeSuiTransactionData,
  encodeSuiTransferTransactionData,
  SuiTransactionMismatchError,
  verifySuiTransferTransactionData,
  type DecodedSuiTransactionData,
  type SuiObjectRef,
  type SuiTransferExpectation,
  type SuiTransferTransactionParams,
} from './sui-transaction-data.js';
