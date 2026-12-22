/**
 * The two-asset Afterlight tour: one fictional ledger behind every tour screen.
 *
 * Everything here is sample data held in memory. Amounts are integers (sats,
 * micro-STX and euro cents) so a displayed figure is never the result of a
 * float round trip. State holds only what the visitor chose; every amount,
 * list and answer is derived from it on demand.
 */

export const SATS_PER_BTC = 100_000_000;
export const MICRO_PER_STX = 1_000_000;

export const TOUR_FIXTURE = {
  currency: 'EUR',
  btcSats: 142_500_000,
  stxMicro: 18_500_000_000,
  btcPriceCents: 8_000_000,
  stxPriceCents: 120,
  receiptSats: 25_000,
  btcChangePercent: 2.5,
  stxChangePercent: -1.64,
  bestBidCents: 7_999_500,
  bestAskCents: 8_000_500,
} as const;

export const TOUR_UNITS = ['btc', 'sats'] as const;
export type TourUnit = (typeof TOUR_UNITS)[number];
export const TOUR_PERIODS = ['day', 'week', 'month'] as const;
export type TourPeriod = (typeof TOUR_PERIODS)[number];
export const TOUR_MARKET_MODES = ['candles', 'depth'] as const;
export type TourMarketMode = (typeof TOUR_MARKET_MODES)[number];
export const TOUR_FILTERS = ['all', 'in', 'out'] as const;
export type TourFilter = (typeof TOUR_FILTERS)[number];
export const TOUR_QUESTIONS = ['holdings', 'deposit', 'spread'] as const;
export type TourQuestion = (typeof TOUR_QUESTIONS)[number];
export const TOUR_LABS = ['invoice', 'transaction', 'receipt'] as const;
export type TourLab = (typeof TOUR_LABS)[number];

export interface TourState {
  unit: TourUnit;
  masked: boolean;
  /** Whether the single demo receipt of 25,000 sats is present. */
  receipt: boolean;
  period: TourPeriod;
  marketMode: TourMarketMode;
  filter: TourFilter;
  question: TourQuestion;
  lab: TourLab;
}

export const INITIAL_TOUR_STATE: TourState = {
  unit: 'btc',
  masked: false,
  receipt: false,
  period: 'day',
  marketMode: 'candles',
  filter: 'all',
  question: 'holdings',
  lab: 'invoice',
};

export type TourAction =
  | { type: 'receipt/simulate' }
  | { type: 'receipt/undo' }
  | { type: 'mask/toggle' }
  | { type: 'unit/set'; unit: TourUnit }
  | { type: 'period/set'; period: TourPeriod }
  | { type: 'market/set'; mode: TourMarketMode }
  | { type: 'filter/set'; filter: TourFilter }
  | { type: 'question/set'; question: TourQuestion }
  | { type: 'lab/set'; lab: TourLab }
  | { type: 'reset' };

/**
 * The receipt is a flag, not a counter: simulating it twice, or from two
 * screens at once, still credits exactly one event, and undo removes exactly
 * that event.
 */
export function tourReducer(state: TourState, action: TourAction): TourState {
  switch (action.type) {
    case 'receipt/simulate':
      return state.receipt ? state : { ...state, receipt: true };
    case 'receipt/undo':
      return state.receipt ? { ...state, receipt: false } : state;
    case 'mask/toggle':
      return { ...state, masked: !state.masked };
    case 'unit/set':
      return { ...state, unit: action.unit };
    case 'period/set':
      return { ...state, period: action.period };
    case 'market/set':
      return { ...state, marketMode: action.mode };
    case 'filter/set':
      return { ...state, filter: action.filter };
    case 'question/set':
      return { ...state, question: action.question };
    case 'lab/set':
      return { ...state, lab: action.lab };
    case 'reset':
      return INITIAL_TOUR_STATE;
  }
}

/* ---------------------------------------------------------------- amounts */

export const MASK = '••••••';

const groupFormatter = new Intl.NumberFormat('en-IE', { maximumFractionDigits: 0 });

function group(value: number): string {
  return groupFormatter.format(value);
}

/** Euro cents to text. Whole euros drop the decimals; anything else shows two. */
export function formatEuroCents(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const absolute = Math.abs(cents);
  const euros = Math.floor(absolute / 100);
  const remainder = absolute % 100;
  const fraction = remainder === 0 ? '' : `.${String(remainder).padStart(2, '0')}`;
  return `${sign}€${group(euros)}${fraction}`;
}

/** Sats to a BTC string by integer division, trailing zeros trimmed. */
export function formatBtcFromSats(sats: number): string {
  const whole = Math.floor(sats / SATS_PER_BTC);
  const fraction = String(sats % SATS_PER_BTC)
    .padStart(8, '0')
    .replace(/0+$/, '');
  return fraction === '' ? group(whole) : `${group(whole)}.${fraction}`;
}

export function formatBitcoin(sats: number, unit: TourUnit): string {
  return unit === 'sats' ? `${group(sats)} sats` : `${formatBtcFromSats(sats)} BTC`;
}

export function formatStx(micro: number): string {
  return `${group(Math.floor(micro / MICRO_PER_STX))} STX`;
}

/** Value in cents of an integer quantity at an integer price, without floats. */
function valueCents(quantity: number, priceCents: number, unitsPerCoin: number): number {
  return Number((BigInt(quantity) * BigInt(priceCents)) / BigInt(unitsPerCoin));
}

/* ----------------------------------------------------------------- history */

const BTC_CLOSES: Record<TourPeriod, readonly number[]> = {
  day: [
    78050, 78160, 78360, 78305, 78425, 78245, 78200, 77980, 78060, 77900, 77720, 78030, 77940,
    78300, 78400, 78335, 78630, 78780, 79080, 78915, 79005, 78750, 78825, 78630, 78340, 78520,
    78380, 78680, 78745, 79085, 79270, 79205, 79550, 79860, 79700, 79820, 79590, 79340, 79405,
    79160, 79285, 79640, 79515, 79630, 79925, 80220, 80100, 79880, 80000,
  ],
  week: [
    76200, 76050, 76320, 76800, 77100, 76500, 77320, 78100, 78000, 77770, 78320, 77100, 76755,
    77100, 77200, 76800, 76400, 77050, 78300, 78050, 78700, 79000, 79550, 79200, 80000,
  ],
  month: [
    72900, 70220, 70570, 71200, 70850, 72200, 73200, 75400, 75140, 75800, 75330, 75050, 77020,
    76170, 77300, 77205, 77320, 78230, 76900, 75070, 75230, 76080, 76400, 76500, 76200, 77300,
    78100, 76755, 76400, 78300, 80000,
  ],
};

/** STX opening price for each range, in cents. It ends every range at 120. */
const STX_OPEN_CENTS: Record<TourPeriod, number> = { day: 122, week: 114, month: 105 };

export const TOUR_PERIOD_LABELS: Record<TourPeriod, string> = {
  day: '1D',
  week: '1W',
  month: '1M',
};

export function btcCloses(period: TourPeriod): readonly number[] {
  return BTC_CLOSES[period];
}

/** Portfolio value in cents at each sample of the range, at the opening balance. */
function marketSeriesCents(period: TourPeriod): number[] {
  const closes = BTC_CLOSES[period];
  const open = STX_OPEN_CENTS[period];
  const last = closes.length - 1;
  return closes.map((close, index) => {
    const stxPrice = open + ((TOUR_FIXTURE.stxPriceCents - open) * index) / last;
    return Math.round(
      (close * 100 * TOUR_FIXTURE.btcSats) / SATS_PER_BTC +
        (stxPrice * TOUR_FIXTURE.stxMicro) / MICRO_PER_STX
    );
  });
}

/* ---------------------------------------------------------------- activity */

export type TourDirection = 'in' | 'out';

export interface TourActivity {
  id: string;
  asset: 'btc' | 'stx';
  direction: TourDirection;
  /** Sats for BTC, micro-STX for STX. */
  quantity: number;
  when: string;
  /** True only for the simulated receipt. */
  simulated: boolean;
}

const RECEIPT_ACTIVITY: TourActivity = {
  id: 'tour-receipt',
  asset: 'btc',
  direction: 'in',
  quantity: TOUR_FIXTURE.receiptSats,
  when: 'Just now',
  simulated: true,
};

const HISTORY: readonly TourActivity[] = [
  {
    id: 'tour-btc-out',
    asset: 'btc',
    direction: 'out',
    quantity: 5_000_000,
    when: '33 days ago',
    simulated: false,
  },
  {
    id: 'tour-btc-in',
    asset: 'btc',
    direction: 'in',
    quantity: 147_500_000,
    when: '35 days ago',
    simulated: false,
  },
  {
    id: 'tour-stx-in',
    asset: 'stx',
    direction: 'in',
    quantity: 18_500_000_000,
    when: '42 days ago',
    simulated: false,
  },
];

/* ------------------------------------------------------------------ derive */

export interface TourHolding {
  asset: 'btc' | 'stx';
  name: string;
  ticker: string;
  /** Empty when masked, so no hidden amount reaches the page. */
  amount: string;
  fiat: string;
  changePercent: number;
  /** Share of the total in basis points (8370 is 83.70%). */
  shareBps: number;
}

export interface TourActivityRow extends TourActivity {
  title: string;
  amount: string;
  fiat: string;
}

export interface TourAnswer {
  question: TourQuestion;
  prompt: string;
  text: string;
  /** Where the answer came from, in words. */
  basis: string;
  /** What kind of source backs it. */
  source: 'wallet-read' | 'local-activity' | 'sample-book';
  inspectLabel: string;
  payload: string;
}

export interface TourView {
  masked: boolean;
  btcSats: number;
  totalCents: number;
  total: string;
  /** Market movement over the range at the opening balance. Never includes a deposit. */
  marketChange: string;
  /** The deposit as its own cash flow, present only after the receipt. */
  depositNote: string;
  seriesCents: number[];
  chartSummary: string;
  holdings: TourHolding[];
  activity: TourActivityRow[];
  /** Every event, whatever the Activity filter says. A wallet's history reads this. */
  allActivity: TourActivityRow[];
  answer: TourAnswer;
  receiptLabel: string;
}

export const TOUR_PROMPTS: Record<TourQuestion, string> = {
  holdings: "What's in my stack?",
  deposit: 'What just came in?',
  spread: "What's the spread?",
};

function share(partCents: number, totalCents: number): number {
  return totalCents === 0 ? 0 : Math.round((partCents * 10_000) / totalCents);
}

function activityRow(event: TourActivity, state: TourState): TourActivityRow {
  const sign = event.direction === 'in' ? '+' : '−';
  const isBtc = event.asset === 'btc';
  const quantity = isBtc ? formatBitcoin(event.quantity, state.unit) : formatStx(event.quantity);
  const cents = isBtc
    ? valueCents(event.quantity, TOUR_FIXTURE.btcPriceCents, SATS_PER_BTC)
    : valueCents(event.quantity, TOUR_FIXTURE.stxPriceCents, MICRO_PER_STX);
  return {
    ...event,
    title: event.direction === 'in' ? 'Received' : 'Sent',
    amount: state.masked ? MASK : `${sign}${quantity}`,
    fiat: state.masked ? 'Hidden' : `${sign}${formatEuroCents(cents)}`,
  };
}

function buildAnswer(state: TourState, btcSats: number, totalCents: number): TourAnswer {
  const prompt = TOUR_PROMPTS[state.question];
  if (state.question === 'spread') {
    const spread = TOUR_FIXTURE.bestAskCents - TOUR_FIXTURE.bestBidCents;
    return {
      question: 'spread',
      prompt,
      text: `The highest bid is ${formatEuroCents(TOUR_FIXTURE.bestBidCents)}. The lowest ask is ${formatEuroCents(TOUR_FIXTURE.bestAskCents)}. The spread is ${formatEuroCents(spread)}.`,
      basis: 'Based on the sample BTC/EUR order book. These are public market figures, not yours.',
      source: 'sample-book',
      inspectLabel: 'Inspect the demo source',
      payload: JSON.stringify(
        {
          source: 'demo.depth',
          bid: TOUR_FIXTURE.bestBidCents / 100,
          ask: TOUR_FIXTURE.bestAskCents / 100,
        },
        null,
        2
      ),
    };
  }
  if (state.masked) {
    return {
      question: state.question,
      prompt,
      text: 'Balances are hidden. Show them to read this answer.',
      basis: 'Nothing personal is shown while balances are hidden.',
      source: state.question === 'holdings' ? 'wallet-read' : 'local-activity',
      inspectLabel:
        state.question === 'holdings' ? 'Inspect the read request' : 'Inspect the demo source',
      payload: 'Hidden',
    };
  }
  if (state.question === 'deposit') {
    return {
      question: 'deposit',
      prompt,
      text: state.receipt
        ? `You received ${formatBitcoin(TOUR_FIXTURE.receiptSats, state.unit)}. That is a deposit of ${formatEuroCents(valueCents(TOUR_FIXTURE.receiptSats, TOUR_FIXTURE.btcPriceCents, SATS_PER_BTC))} at the sample price, not a market gain.`
        : 'No deposits in the last 30 days. Simulate one in Portfolio to see it here.',
      basis: 'Based on the local activity list. No agent request was sent.',
      source: 'local-activity',
      inspectLabel: 'Inspect the demo source',
      payload: JSON.stringify({ source: 'demo.activity', period: '30 days' }, null, 2),
    };
  }
  return {
    question: 'holdings',
    prompt,
    text: `Your demo wallets hold ${formatBitcoin(btcSats, state.unit)} and ${formatStx(TOUR_FIXTURE.stxMicro)}. Together they are worth ${formatEuroCents(totalCents)} at the sample prices.`,
    basis: 'Based on two sample wallet reads, one per chain, and sample EUR prices.',
    source: 'wallet-read',
    inspectLabel: 'Inspect the read request',
    payload: JSON.stringify(
      ['btc', 'stx'].map((chain) => ({
        name: 'get_wallet_summary',
        arguments: { chain, address: `<sample ${chain.toUpperCase()} address>`, currency: 'eur' },
      })),
      null,
      2
    ),
  };
}

export function deriveTour(state: TourState): TourView {
  const btcSats = TOUR_FIXTURE.btcSats + (state.receipt ? TOUR_FIXTURE.receiptSats : 0);
  const btcCents = valueCents(btcSats, TOUR_FIXTURE.btcPriceCents, SATS_PER_BTC);
  const stxCents = valueCents(TOUR_FIXTURE.stxMicro, TOUR_FIXTURE.stxPriceCents, MICRO_PER_STX);
  const totalCents = btcCents + stxCents;
  const depositCents =
    btcCents - valueCents(TOUR_FIXTURE.btcSats, TOUR_FIXTURE.btcPriceCents, SATS_PER_BTC);

  const market = marketSeriesCents(state.period);
  const open = market[0] ?? 0;
  const close = market[market.length - 1] ?? 0;
  const marketDelta = close - open;
  const percent = open === 0 ? 0 : (marketDelta * 100) / open;
  const seriesCents = state.receipt ? [...market, totalCents] : market;
  const rangeLabel = TOUR_PERIOD_LABELS[state.period];

  const events = state.receipt ? [RECEIPT_ACTIVITY, ...HISTORY] : [...HISTORY];
  const filtered =
    state.filter === 'all' ? events : events.filter((event) => event.direction === state.filter);

  return {
    masked: state.masked,
    btcSats,
    totalCents,
    total: state.masked ? MASK : formatEuroCents(totalCents),
    marketChange: state.masked
      ? 'Balances hidden'
      : `${marketDelta >= 0 ? '+' : ''}${formatEuroCents(marketDelta)} (${marketDelta >= 0 ? '+' : ''}${percent.toFixed(2)}%) market · ${rangeLabel}`,
    depositNote: !state.receipt
      ? ''
      : state.masked
        ? 'Includes one demo deposit'
        : `+${formatEuroCents(depositCents)} deposit, counted separately`,
    seriesCents,
    chartSummary: state.masked
      ? 'Sample portfolio value with balances hidden'
      : `Sample portfolio value over ${rangeLabel}, from ${formatEuroCents(open)} to ${formatEuroCents(totalCents)}${state.receipt ? `, including a ${formatEuroCents(depositCents)} deposit` : ''}`,
    holdings: [
      {
        asset: 'btc',
        name: 'Bitcoin',
        ticker: 'BTC',
        amount: state.masked ? MASK : formatBitcoin(btcSats, state.unit),
        fiat: state.masked ? 'Hidden' : formatEuroCents(btcCents),
        changePercent: TOUR_FIXTURE.btcChangePercent,
        shareBps: share(btcCents, totalCents),
      },
      {
        asset: 'stx',
        name: 'Stacks',
        ticker: 'STX',
        amount: state.masked ? MASK : formatStx(TOUR_FIXTURE.stxMicro),
        fiat: state.masked ? 'Hidden' : formatEuroCents(stxCents),
        changePercent: TOUR_FIXTURE.stxChangePercent,
        shareBps: share(stxCents, totalCents),
      },
    ],
    activity: filtered.map((event) => activityRow(event, state)),
    allActivity: events.map((event) => activityRow(event, state)),
    answer: buildAnswer(state, btcSats, totalCents),
    receiptLabel: state.receipt
      ? 'Undo demo deposit'
      : `Simulate +${group(TOUR_FIXTURE.receiptSats)} sats`,
  };
}

/* ------------------------------------------------------------------ market */

export interface TourCandle {
  open: number;
  high: number;
  low: number;
  close: number;
}

/** Illustrative BTC/EUR candles built from consecutive sample closes. */
export function tourCandles(period: TourPeriod): TourCandle[] {
  const closes = BTC_CLOSES[period];
  return closes.slice(1).map((close, index) => {
    const open = closes[index] ?? close;
    const wick = 40 + ((index * 37) % 90);
    return { open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick };
  });
}

export interface TourDepthLevel {
  priceCents: number;
  /** Cumulative size in sats at or better than this price. */
  cumulativeSats: number;
}

/** A fixed sample order book around the €79,995 bid and €80,005 ask. */
export function tourDepth(): { bids: TourDepthLevel[]; asks: TourDepthLevel[] } {
  const sizes = [18, 31, 22, 47, 39, 64, 52, 88, 71, 120];
  let bidTotal = 0;
  let askTotal = 0;
  const bids = sizes.map((size, index) => {
    bidTotal += size * 1_000_000;
    return { priceCents: TOUR_FIXTURE.bestBidCents - index * 2_500, cumulativeSats: bidTotal };
  });
  const asks = sizes.map((size, index) => {
    askTotal += (size + 6) * 1_000_000;
    return { priceCents: TOUR_FIXTURE.bestAskCents + index * 2_500, cumulativeSats: askTotal };
  });
  return { bids, asks };
}
