import type {
  Activity,
  Balance,
  BtcTransaction,
  Chain,
  CreateWallet,
  Currency,
  HealthPosition,
  Price,
  PriceHistoryPoint,
  Transaction,
  Wallet,
} from '@stackr/models';
import type { HealthAddressesByChain } from '@stackr/queries';
import type { GoldPrice } from '@stackr/services';

import { syntheticQuote, syntheticUsdPrice, type SyntheticPriceSeeds } from './synthetic-prices';

/**
 * Deterministic, 100% synthetic demo portfolio fixtures.
 *
 * Every address passes `@stackr/models` `validateAddress`, belongs to no real
 * person, and resolves synchronously without external API keys or rate limits.
 * Real watch-only and connected wallets continue to use live chain adapters.
 */
export const DEMO_BTC_ADDRESS = 'bc1qdemo0000000000000000000000000000000001';
export const DEMO_ETH_ADDRESS = '0xDE00000000000000000000000000000000000001';
export const DEMO_STX_ADDRESS = 'SP2DEMO00000000000000000000000000000001';
export const DEMO_SOL_ADDRESS = 'Demo111111111111111111111111111111111111111';

export const DEMO_WALLETS: CreateWallet[] = [
  {
    label: 'Demo · Bitcoin Vault',
    chain: 'btc',
    address: DEMO_BTC_ADDRESS,
  },
  {
    label: 'Demo · Ethereum Main',
    chain: 'eth',
    address: DEMO_ETH_ADDRESS,
  },
  {
    label: 'Demo · Stacks DeFi',
    chain: 'stx',
    address: DEMO_STX_ADDRESS,
  },
  {
    label: 'Demo · Solana Hot',
    chain: 'sol',
    address: DEMO_SOL_ADDRESS,
  },
];

export const DEMO_CASH_HOLDING = {
  label: 'Demo · Treasury Savings',
  amount: 18_500,
  currency: 'eur' as Currency,
  interestRate: 3.25,
};

export const DEMO_GOLD_HOLDING = {
  label: 'Demo · Vaulted Gold',
  quantity: 2.5,
  unit: 'oz' as const,
};

const DEMO_KEYS = new Set(DEMO_WALLETS.map((w) => `${w.chain}:${w.address.toLowerCase()}`));

export function isDemoAddress(chain: Chain, address: string): boolean {
  return DEMO_KEYS.has(`${chain}:${address.toLowerCase()}`);
}

export function isDemoWallet(wallet: Pick<Wallet, 'chain' | 'address'>): boolean {
  return isDemoAddress(wallet.chain, wallet.address);
}

const SNAPSHOT_ISO = '2026-12-15T08:00:00.000Z';

const SYNTHETIC_BALANCES: Record<string, { rawBalance: string; balance: string }> = {
  [`btc:${DEMO_BTC_ADDRESS.toLowerCase()}`]: {
    rawBalance: '142500000',
    balance: '1.42500000',
  },
  [`eth:${DEMO_ETH_ADDRESS.toLowerCase()}`]: {
    rawBalance: '14650000000000000000',
    balance: '14.6500',
  },
  [`stx:${DEMO_STX_ADDRESS.toLowerCase()}`]: {
    rawBalance: '18500000000',
    balance: '18500.00',
  },
  [`sol:${DEMO_SOL_ADDRESS.toLowerCase()}`]: {
    rawBalance: '142800000000',
    balance: '142.8000',
  },
};

export function getDemoBalance(chain: Chain, address: string): Balance | undefined {
  const entry = SYNTHETIC_BALANCES[`${chain}:${address.toLowerCase()}`];
  if (!entry) return undefined;
  return {
    chain,
    address,
    rawBalance: entry.rawBalance,
    balance: entry.balance,
    updatedAt: SNAPSHOT_ISO,
  };
}

const FX_RATE: Record<Currency, number> = {
  usd: 1,
  eur: 0.92,
  gbp: 0.79,
  jpy: 153.5,
  cad: 1.42,
  aud: 1.56,
};

export function getDemoPrices(
  chains: Chain[],
  currency: Currency,
  seeds: SyntheticPriceSeeds = {}
): Price[] {
  const fx = FX_RATE[currency];
  return chains.map((chain) => {
    const base = syntheticQuote(chain, seeds);
    return {
      chain,
      usdPrice: base.usdPrice,
      fiatPrice: Number((base.usdPrice * fx).toFixed(2)),
      currency,
      change24h: base.change24h,
      updatedAt: SNAPSHOT_ISO,
    };
  });
}

const SPARKLINE_SHAPES: Record<Chain, number[]> = {
  btc: [0.955, 0.962, 0.958, 0.971, 0.985, 0.979, 0.992, 1.0],
  eth: [0.972, 0.968, 0.979, 0.988, 0.981, 0.994, 0.996, 1.0],
  stx: [0.935, 0.948, 0.942, 0.965, 0.974, 0.989, 0.995, 1.0],
  sol: [1.018, 1.012, 1.021, 1.008, 1.014, 1.005, 1.002, 1.0],
  sui: [0.975, 0.981, 0.986, 0.984, 0.991, 0.995, 0.998, 1.0],
};

/**
 * A 24h demo sparkline that starts where the quoted 24h change implies and
 * ends on the quoted price, so its direction and colour always agree with the
 * change shown beside it. The chain's shape only adds texture: its deviation
 * from its own straight line rides on the trend the change sets.
 */
export function getDemoSparkline(
  chain: Chain,
  currency: Currency,
  seeds: SyntheticPriceSeeds = {}
): number[] {
  const quote = syntheticQuote(chain, seeds);
  const base = quote.usdPrice * FX_RATE[currency];
  const shape = SPARKLINE_SHAPES[chain];
  const shapeStart = shape[0] ?? 1;
  const shapeEnd = shape[shape.length - 1] ?? 1;
  const growth = 1 + quote.change24h / 100;
  const trendStart = growth > 0 ? 1 / growth : 1;
  const last = shape.length - 1;
  return shape.map((factor, i) => {
    const t = last > 0 ? i / last : 1;
    const texture = factor - (shapeStart + (shapeEnd - shapeStart) * t);
    const trend = trendStart + (1 - trendStart) * t;
    return Number((base * (trend + texture)).toFixed(base >= 100 ? 2 : 6));
  });
}

export function generateSyntheticHistoryForPrice(
  basePrice: number,
  rangeDays: number,
  seed: number = 1,
  nowMs: number = Date.now()
): PriceHistoryPoint[] {
  const count = 120;
  const spanMs = Math.max(rangeDays, 1) * 86_400_000;
  const stepMs = spanMs / (count - 1);
  const phase = seed * 0.7;
  const waveAt = (t: number) =>
    Math.sin(t * Math.PI * 5 + phase) * 0.032 +
    Math.cos(t * Math.PI * 11 + phase * 1.3) * 0.014 +
    (t - 0.5) * 0.055;
  const endOffset = waveAt(1);

  return Array.from({ length: count }, (_, i) => {
    const t = i / (count - 1);
    // Shifted so the last point lands on `basePrice`, the price every other
    // synthetic view (order book mid, demo valuation) uses.
    const wave = waveAt(t) - endOffset;
    return {
      timestamp: Math.round(nowMs - spanMs + i * stepMs),
      price: Number((basePrice * (1 + wave)).toFixed(basePrice >= 100 ? 2 : 4)),
    };
  });
}

/**
 * Deterministic synthetic market history for `/market` Mock mode and offline
 * fallbacks. Emits 120 points across `rangeDays` so Bollinger Bands (20),
 * EMA 20 and RSI 14 all warm up cleanly without hitting CoinGecko.
 */
export function generateSyntheticPriceHistory(
  chain: Chain,
  rangeDays: number,
  currency: Currency,
  nowMs: number = Date.now(),
  seeds: SyntheticPriceSeeds = {}
): PriceHistoryPoint[] {
  const base = syntheticUsdPrice(chain, seeds) * FX_RATE[currency];
  return generateSyntheticHistoryForPrice(base, rangeDays, chain.charCodeAt(0), nowMs);
}

export function getDemoGoldPrice(currency: Currency): GoldPrice {
  const fx = FX_RATE[currency];
  return {
    fiatPerOunce: Number((2_645 * fx).toFixed(2)),
    change24h: 0.64,
    currency,
  };
}

function hoursAgoIso(hours: number, nowMs: number): string {
  return new Date(nowMs - hours * 3_600_000).toISOString();
}

export function getDemoTransactions(
  chain: Chain,
  address: string,
  nowMs: number = Date.now()
): Transaction[] {
  if (!isDemoAddress(chain, address)) return [];

  if (chain === 'btc') {
    return [
      {
        hash: '000000000000000000000000000000000000000000000000000000000000de01',
        chain: 'btc',
        type: 'receive',
        amount: '0.12500000',
        counterparty: 'bc1qdemo9000000000000000000000000000000091',
        timestamp: hoursAgoIso(1.5, nowMs),
        confirmed: true,
      },
      {
        hash: '000000000000000000000000000000000000000000000000000000000000de02',
        chain: 'btc',
        type: 'send',
        amount: '0.02000000',
        counterparty: 'bc1qdemo9000000000000000000000000000000092',
        timestamp: hoursAgoIso(9, nowMs),
        confirmed: true,
      },
      {
        hash: '000000000000000000000000000000000000000000000000000000000000de03',
        chain: 'btc',
        type: 'receive',
        amount: '0.32000000',
        counterparty: 'bc1qdemo9000000000000000000000000000000093',
        timestamp: hoursAgoIso(36, nowMs),
        confirmed: true,
      },
    ];
  }

  if (chain === 'eth') {
    return [
      {
        hash: '0xdemo000000000000000000000000000000000000000000000000000000000101',
        chain: 'eth',
        type: 'receive',
        amount: '1.8500',
        counterparty: '0xde00000000000000000000000000000000000091',
        timestamp: hoursAgoIso(3, nowMs),
        confirmed: true,
      },
      {
        hash: '0xdemo000000000000000000000000000000000000000000000000000000000102',
        chain: 'eth',
        type: 'send',
        amount: '0.4500',
        counterparty: '0xde00000000000000000000000000000000000092',
        timestamp: hoursAgoIso(18, nowMs),
        confirmed: true,
      },
    ];
  }

  if (chain === 'stx') {
    return [
      {
        hash: '0xdemo000000000000000000000000000000000000000000000000000000000201',
        chain: 'stx',
        type: 'receive',
        amount: '2500.00',
        counterparty: 'SP2DEMO00000000000000000000000000000091',
        timestamp: hoursAgoIso(5, nowMs),
        confirmed: true,
      },
      {
        hash: '0xdemo000000000000000000000000000000000000000000000000000000000202',
        chain: 'stx',
        type: 'send',
        amount: '400.00',
        counterparty: 'SP2DEMO00000000000000000000000000000092',
        timestamp: hoursAgoIso(28, nowMs),
        confirmed: true,
      },
    ];
  }

  if (chain === 'sol') {
    return [
      {
        hash: 'DemoSig11111111111111111111111111111111111111111111111111111111111',
        chain: 'sol',
        type: 'receive',
        amount: '18.5000',
        counterparty: 'DemoPeer111111111111111111111111111111111111',
        timestamp: hoursAgoIso(7, nowMs),
        confirmed: true,
      },
    ];
  }

  return [];
}

export function getDemoActivities(
  wallets: readonly Pick<Wallet, 'chain' | 'address'>[],
  nowMs: number = Date.now()
): Activity[] {
  return wallets
    .filter((w) => isDemoAddress(w.chain, w.address))
    .flatMap((wallet) =>
      getDemoTransactions(wallet.chain, wallet.address, nowMs).map<Activity>((tx) => ({
        ...tx,
        source: wallet.chain,
        wallet: wallet.address,
        direction: tx.type === 'receive' ? 'incoming' : tx.type === 'send' ? 'outgoing' : 'unknown',
        category: tx.type === 'unknown' ? 'unknown' : 'transfer',
      }))
    )
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
}

export function getDemoHealthPositions(addressesByChain: HealthAddressesByChain): HealthPosition[] {
  const positions: HealthPosition[] = [];

  if (addressesByChain.eth?.some((addr) => isDemoAddress('eth', addr))) {
    positions.push({
      chain: 'eth',
      protocol: 'aave-v3',
      address: DEMO_ETH_ADDRESS,
      collateralValueUsd: 38_400,
      debtValueUsd: 12_800,
      liquidationRisk: 0.41,
      native: {
        healthFactor: 2.44,
        ltv: 0.33,
        liquidationLtv: 0.81,
      },
      oracle: 'Chainlink (synthetic demo)',
      updatedAt: SNAPSHOT_ISO,
    });
  }

  if (addressesByChain.stx?.some((addr) => isDemoAddress('stx', addr))) {
    positions.push({
      chain: 'stx',
      protocol: 'granite',
      address: DEMO_STX_ADDRESS,
      collateralValueUsd: 24_600,
      debtValueUsd: 11_900,
      liquidationRisk: 0.62,
      native: {
        ltv: 0.48,
        liquidationLtv: 0.78,
      },
      oracle: 'Pyth (synthetic demo)',
      updatedAt: SNAPSHOT_ISO,
    });
  }

  return positions;
}

export const DEMO_BTC_TIP_HEIGHT = 928_420;

export function isDemoBtcTxid(txid: string): boolean {
  return /^0{60}de0[1-3]$/i.test(txid);
}

export function getDemoBtcTransaction(txid: string): BtcTransaction | undefined {
  if (!isDemoBtcTxid(txid)) return undefined;
  const normalized = txid.toLowerCase();
  const isSend = normalized.endsWith('de02');

  return {
    txid: normalized,
    version: 2,
    locktime: 0,
    size: 223,
    weight: 562,
    vsize: 141,
    fee: 1_974,
    feeRate: 14.0,
    inputs: [
      {
        prevTxid: '000000000000000000000000000000000000000000000000000000000000aa01',
        prevVout: 0,
        address: isSend ? DEMO_BTC_ADDRESS : 'bc1qdemo9000000000000000000000000000000091',
        value: isSend ? 5_000_000 : 15_000_000,
        scriptType: 'v0_p2wpkh',
        isCoinbase: false,
        sequence: 0xfffffffd,
        hasWitness: true,
      },
    ],
    outputs: isSend
      ? [
          {
            index: 0,
            address: 'bc1qdemo9000000000000000000000000000000092',
            value: 2_000_000,
            scriptType: 'v0_p2wpkh',
          },
          {
            index: 1,
            address: DEMO_BTC_ADDRESS,
            value: 2_998_026,
            scriptType: 'v0_p2wpkh',
          },
        ]
      : [
          {
            index: 0,
            address: DEMO_BTC_ADDRESS,
            value: normalized.endsWith('de03') ? 32_000_000 : 12_500_000,
            scriptType: 'v0_p2wpkh',
          },
          {
            index: 1,
            address: 'bc1qdemo9000000000000000000000000000000099',
            value: 2_498_026,
            scriptType: 'v0_p2wpkh',
          },
        ],
    status: {
      confirmed: true,
      blockHeight: 928_412,
      blockHash: '00000000000000000002demo0000000000000000000000000000000000000001',
      blockTime: SNAPSHOT_ISO,
    },
    flags: {
      rbf: true,
      segwit: true,
      taproot: false,
    },
  };
}
