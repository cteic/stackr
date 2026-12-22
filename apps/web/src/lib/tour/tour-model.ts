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
/** Prices are held in micro-euros so a coin worth less than a euro keeps its precision. */
export const MICRO_EUR_PER_EUR = 1_000_000;
const MICRO_EUR_PER_CENT = 10_000;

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

/** Where a market figure came from: a public market source, or the built-in sample. */
export type TourSource = 'live' | 'sample';

/** `pending` until a live source first answers, `failed` when it gave up. */
export type TourFeedStatus = 'live' | 'pending' | 'failed';

/** EUR prices for the two coins. Holdings stay the sample amounts whatever the source. */
export interface TourPrices {
  btcMicroEur: number;
  stxMicroEur: number;
  /** 24h change in percent, or null when the source sent none. */
  btcChangePercent: number | null;
  stxChangePercent: number | null;
  source: TourSource;
}

export const SAMPLE_PRICES: TourPrices = {
  btcMicroEur: TOUR_FIXTURE.btcPriceCents * MICRO_EUR_PER_CENT,
  stxMicroEur: TOUR_FIXTURE.stxPriceCents * MICRO_EUR_PER_CENT,
  btcChangePercent: TOUR_FIXTURE.btcChangePercent,
  stxChangePercent: TOUR_FIXTURE.stxChangePercent,
  source: 'sample',
};

/** BTC and STX prices at the same sample times, oldest first, in micro-euros. */
export interface TourPriceHistory {
  btcMicroEur: readonly number[];
  stxMicroEur: readonly number[];
}

export interface TourDepthLevel {
  priceCents: number;
  /** Cumulative size in sats at or better than this price. */
  cumulativeSats: number;
}

export interface TourBook {
  bestBidCents: number;
  bestAskCents: number;
  /** Best level first. */
  bids: TourDepthLevel[];
  asks: TourDepthLevel[];
  source: TourSource;
}

/** The public market data behind the tour. Anything missing falls back to the sample. */
export interface TourMarket {
  prices: TourPrices;
  /** Real prices over the selected range, or null for the sample shape. */
  history: TourPriceHistory | null;
  /** The live book, or null for a sample book around the BTC price. */
  book: TourBook | null;
}

export const SAMPLE_MARKET: TourMarket = { prices: SAMPLE_PRICES, history: null, book: null };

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

/** Price in micro-euros to text: cents from €10 up, up to four decimals below. */
export function formatEuroPrice(microEur: number): string {
  if (microEur >= 10 * MICRO_EUR_PER_EUR) {
    return formatEuroCents(Math.round(microEur / MICRO_EUR_PER_CENT));
  }
  const hundredths = Math.round(microEur / 100);
  const euros = Math.floor(hundredths / 10_000);
  const fraction = String(hundredths % 10_000)
    .padStart(4, '0')
    .replace(/0{1,2}$/, '');
  return `€${group(euros)}.${fraction}`;
}

/**
 * Value in cents of an integer quantity at an integer micro-euro price,
 * rounded half up in integer arithmetic so no float touches a total.
 */
export function valueCents(quantity: number, priceMicroEur: number, unitsPerCoin: number): number {
  const numerator = BigInt(quantity) * BigInt(priceMicroEur);
  const denominator = BigInt(unitsPerCoin) * BigInt(MICRO_EUR_PER_CENT);
  const two = BigInt(2);
  return Number((numerator * two + denominator) / (denominator * two));
}

/** The simulated receipt's value at the BTC price in use. */
export function receiptCents(prices: TourPrices): number {
  return valueCents(TOUR_FIXTURE.receiptSats, prices.btcMicroEur, SATS_PER_BTC);
}

export function priceCents(microEur: number): number {
  return Math.round(microEur / MICRO_EUR_PER_CENT);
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

/** How many points the chart draws for each range, live or sample. */
export function tourSampleCount(period: TourPeriod): number {
  return BTC_CLOSES[period].length;
}

/** The last BTC sample close, the price every sample shape is scaled to end at. */
const SAMPLE_BTC_CLOSE = 80_000;

/**
 * Portfolio value in cents at each sample of the range, at the opening
 * balance. Real history prices each step when there is one; otherwise the
 * sample shape is scaled to end at the current prices. Either way the last
 * step is the current prices, so the chart ends on the total.
 */
function marketSeriesCents(
  period: TourPeriod,
  prices: TourPrices,
  history: TourPriceHistory | null
): number[] {
  const value = (btcMicroEur: number, stxMicroEur: number) =>
    valueCents(TOUR_FIXTURE.btcSats, btcMicroEur, SATS_PER_BTC) +
    valueCents(TOUR_FIXTURE.stxMicro, stxMicroEur, MICRO_PER_STX);
  const now = value(prices.btcMicroEur, prices.stxMicroEur);
  if (history && history.btcMicroEur.length >= 2) {
    const steps = history.btcMicroEur
      .slice(0, -1)
      .map((btc, index) => value(btc, history.stxMicroEur[index] ?? prices.stxMicroEur));
    return [...steps, now];
  }
  const closes = BTC_CLOSES[period];
  const stxOpen = (STX_OPEN_CENTS[period] * prices.stxMicroEur) / TOUR_FIXTURE.stxPriceCents;
  const last = closes.length - 1;
  const steps = closes.slice(0, -1).map((close, index) => {
    const btc = Math.round((close * prices.btcMicroEur) / SAMPLE_BTC_CLOSE);
    const stx = Math.round(stxOpen + ((prices.stxMicroEur - stxOpen) * index) / last);
    return value(btc, stx);
  });
  return [...steps, now];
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
  /** Null when the price source sent no 24h change. */
  changePercent: number | null;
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
  source: 'wallet-read' | 'local-activity' | 'sample-book' | 'live-book';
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
  /** True when the market moved the value up or not at all over the range. */
  marketUp: boolean;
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
  /** The prices every figure above uses. */
  prices: TourPrices;
  /** Whether the chart steps are real prices or the sample shape. */
  historySource: TourSource;
  /** The book the spread answer reads: live, or a sample around the BTC price. */
  book: TourBook;
}

export const TOUR_PROMPTS: Record<TourQuestion, string> = {
  holdings: "What's in my stack?",
  deposit: 'What just came in?',
  spread: "What's the spread?",
};

function share(partCents: number, totalCents: number): number {
  return totalCents === 0 ? 0 : Math.round((partCents * 10_000) / totalCents);
}

function activityRow(event: TourActivity, state: TourState, prices: TourPrices): TourActivityRow {
  const sign = event.direction === 'in' ? '+' : '−';
  const isBtc = event.asset === 'btc';
  const quantity = isBtc ? formatBitcoin(event.quantity, state.unit) : formatStx(event.quantity);
  const cents = isBtc
    ? valueCents(event.quantity, prices.btcMicroEur, SATS_PER_BTC)
    : valueCents(event.quantity, prices.stxMicroEur, MICRO_PER_STX);
  return {
    ...event,
    title: event.direction === 'in' ? 'Received' : 'Sent',
    amount: state.masked ? MASK : `${sign}${quantity}`,
    fiat: state.masked ? 'Hidden' : `${sign}${formatEuroCents(cents)}`,
  };
}

function buildAnswer(
  state: TourState,
  btcSats: number,
  totalCents: number,
  prices: TourPrices,
  book: TourBook
): TourAnswer {
  const prompt = TOUR_PROMPTS[state.question];
  const priceWords = prices.source === 'live' ? 'live' : 'sample';
  if (state.question === 'spread') {
    const spread = book.bestAskCents - book.bestBidCents;
    const live = book.source === 'live';
    return {
      question: 'spread',
      prompt,
      text: `The highest bid is ${formatEuroCents(book.bestBidCents)}. The lowest ask is ${formatEuroCents(book.bestAskCents)}. The spread is ${formatEuroCents(spread)}.`,
      basis: live
        ? 'Based on the live Kraken BTC/EUR order book. These are public market figures, not yours.'
        : 'Based on a sample BTC/EUR order book around the current price. These are public market figures, not yours.',
      source: live ? 'live-book' : 'sample-book',
      inspectLabel: live ? 'Inspect the market source' : 'Inspect the demo source',
      payload: JSON.stringify(
        {
          source: live ? 'kraken.book' : 'demo.depth',
          pair: 'BTC/EUR',
          bid: book.bestBidCents / 100,
          ask: book.bestAskCents / 100,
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
        ? `You received ${formatBitcoin(TOUR_FIXTURE.receiptSats, state.unit)}. That is a deposit of ${formatEuroCents(receiptCents(prices))} at the ${priceWords} price, not a market gain.`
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
    text: `Your demo wallets hold ${formatBitcoin(btcSats, state.unit)} and ${formatStx(TOUR_FIXTURE.stxMicro)}. Together they are worth ${formatEuroCents(totalCents)} at ${priceWords} prices.`,
    basis: `Based on two sample wallet reads, one per chain, and ${priceWords} EUR prices.`,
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

/**
 * Every figure on every tour screen, from the visitor's choices and one set
 * of market data. The market defaults to the sample, so the model stays a
 * pure function that any caller can run without a network.
 */
export function deriveTour(state: TourState, marketData: TourMarket = SAMPLE_MARKET): TourView {
  const { prices, history } = marketData;
  const book = marketData.book ?? sampleBook(prices.btcMicroEur);
  const btcSats = TOUR_FIXTURE.btcSats + (state.receipt ? TOUR_FIXTURE.receiptSats : 0);
  // The receipt is valued once and added, so the deposit note, the activity
  // row and the agent answer all quote the same cents as the total moves by.
  const depositCents = state.receipt ? receiptCents(prices) : 0;
  const btcCents =
    valueCents(TOUR_FIXTURE.btcSats, prices.btcMicroEur, SATS_PER_BTC) + depositCents;
  const stxCents = valueCents(TOUR_FIXTURE.stxMicro, prices.stxMicroEur, MICRO_PER_STX);
  const totalCents = btcCents + stxCents;

  const market = marketSeriesCents(state.period, prices, history);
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
    marketUp: marketDelta >= 0,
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
        changePercent: prices.btcChangePercent,
        shareBps: share(btcCents, totalCents),
      },
      {
        asset: 'stx',
        name: 'Stacks',
        ticker: 'STX',
        amount: state.masked ? MASK : formatStx(TOUR_FIXTURE.stxMicro),
        fiat: state.masked ? 'Hidden' : formatEuroCents(stxCents),
        changePercent: prices.stxChangePercent,
        shareBps: share(stxCents, totalCents),
      },
    ],
    activity: filtered.map((event) => activityRow(event, state, prices)),
    allActivity: events.map((event) => activityRow(event, state, prices)),
    answer: buildAnswer(state, btcSats, totalCents, prices, book),
    receiptLabel: state.receipt
      ? 'Undo demo deposit'
      : `Simulate +${group(TOUR_FIXTURE.receiptSats)} sats`,
    prices,
    historySource: history ? 'live' : 'sample',
    book,
  };
}

/* ------------------------------------------------------------------ market */

export interface TourCandle {
  open: number;
  high: number;
  low: number;
  close: number;
}

/**
 * Illustrative BTC/EUR candles built from consecutive sample closes, scaled
 * so the last close is the BTC price in use. At the sample price this is the
 * original shape ending at €80,000.
 */
export function tourCandles(
  period: TourPeriod,
  btcMicroEur: number = SAMPLE_PRICES.btcMicroEur
): TourCandle[] {
  const scale = btcMicroEur / (SAMPLE_BTC_CLOSE * MICRO_EUR_PER_EUR);
  const closes = BTC_CLOSES[period].map((close) => close * scale);
  return closes.slice(1).map((close, index) => {
    const open = closes[index] ?? close;
    const wick = (40 + ((index * 37) % 90)) * scale;
    return { open, close, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick };
  });
}

/** The sample bid and ask sit this many cents either side of the price (€5). */
const SAMPLE_HALF_SPREAD_CENTS = TOUR_FIXTURE.btcPriceCents - TOUR_FIXTURE.bestBidCents;

/**
 * A sample order book around a BTC price, in cents. At the sample price the
 * bid is €79,995 and the ask €80,005.
 */
export function tourDepth(btcPriceCents: number = TOUR_FIXTURE.btcPriceCents): {
  bids: TourDepthLevel[];
  asks: TourDepthLevel[];
} {
  const sizes = [18, 31, 22, 47, 39, 64, 52, 88, 71, 120];
  const bestBid = btcPriceCents - SAMPLE_HALF_SPREAD_CENTS;
  const bestAsk = btcPriceCents + SAMPLE_HALF_SPREAD_CENTS;
  let bidTotal = 0;
  let askTotal = 0;
  const bids = sizes.map((size, index) => {
    bidTotal += size * 1_000_000;
    return { priceCents: bestBid - index * 2_500, cumulativeSats: bidTotal };
  });
  const asks = sizes.map((size, index) => {
    askTotal += (size + 6) * 1_000_000;
    return { priceCents: bestAsk + index * 2_500, cumulativeSats: askTotal };
  });
  return { bids, asks };
}

/** The sample book as a {@link TourBook}, for when the live book is pending or failed. */
export function sampleBook(btcMicroEur: number): TourBook {
  const { bids, asks } = tourDepth(priceCents(btcMicroEur));
  return {
    bestBidCents: bids[0]?.priceCents ?? 0,
    bestAskCents: asks[0]?.priceCents ?? 0,
    bids,
    asks,
    source: 'sample',
  };
}
