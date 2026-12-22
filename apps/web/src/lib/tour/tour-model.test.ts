import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../bdd';
import {
  deriveTour,
  formatBtcFromSats,
  formatEuroCents,
  formatEuroPrice,
  INITIAL_TOUR_STATE,
  MASK,
  SAMPLE_MARKET,
  SAMPLE_PRICES,
  sampleBook,
  tourCandles,
  tourDepth,
  tourReducer,
  valueCents,
  type TourAction,
  type TourBook,
  type TourMarket,
  type TourState,
} from './tour-model';

const { given, when, then, and } = bdd;

function run(actions: TourAction[], from: TourState = INITIAL_TOUR_STATE): TourState {
  return actions.reduce(tourReducer, from);
}

feature('Afterlight tour: the reversible 25,000 sat receipt', () => {
  scenario('the opening balance matches the fixed sample', () => {
    const view = deriveTour(INITIAL_TOUR_STATE);
    then('the total is €136,200 from 1.425 BTC and 18,500 STX', () => {
      expect(view.total).toBe('€136,200');
      expect(view.btcSats).toBe(142_500_000);
      expect(view.holdings.map((h) => [h.amount, h.fiat])).toEqual([
        ['1.425 BTC', '€114,000'],
        ['18,500 STX', '€22,200'],
      ]);
    });
    and('the day change is market movement only', () => {
      expect(view.marketChange).toBe('+€2,408.75 (+1.80%) market · 1D');
      expect(view.depositNote).toBe('');
    });
  });

  scenario('one receipt adds €20 everywhere it appears', () => {
    let state = INITIAL_TOUR_STATE;
    given('the visitor switches Bitcoin to sats', () => {
      state = run([{ type: 'unit/set', unit: 'sats' }]);
      expect(deriveTour(state).holdings[0]?.amount).toBe('142,500,000 sats');
    });
    when('they simulate the receipt', () => {
      state = run([{ type: 'receipt/simulate' }], state);
    });
    const view = () => deriveTour(state);
    then('sats, BTC value and total move by exactly one event', () => {
      expect(view().holdings[0]?.amount).toBe('142,525,000 sats');
      expect(view().holdings[0]?.fiat).toBe('€114,020');
      expect(view().total).toBe('€136,220');
    });
    and('Stacks is untouched by the unit switch and the receipt', () => {
      expect(view().holdings[1]?.amount).toBe('18,500 STX');
      expect(view().holdings[1]?.fiat).toBe('€22,200');
    });
    and('Activity lists it first as a received event', () => {
      expect(view().activity[0]).toMatchObject({
        id: 'tour-receipt',
        title: 'Received',
        amount: '+25,000 sats',
        fiat: '+€20',
        simulated: true,
      });
    });
    and('it is reported as a deposit, never folded into the market change', () => {
      expect(view().marketChange).toBe('+€2,408.75 (+1.80%) market · 1D');
      expect(view().depositNote).toBe('+€20 deposit, counted separately');
    });
    and('the agent calls it a deposit and cites the local activity list', () => {
      const answer = deriveTour(run([{ type: 'question/set', question: 'deposit' }], state)).answer;
      expect(answer.text).toContain('deposit of €20');
      expect(answer.text).toContain('not a market gain');
      expect(answer.source).toBe('local-activity');
    });
  });

  scenario('repeated activation cannot credit the receipt twice', () => {
    const state = run([
      { type: 'receipt/simulate' },
      { type: 'receipt/simulate' },
      { type: 'receipt/simulate' },
    ]);
    then('the balance holds one receipt', () => {
      expect(deriveTour(state).btcSats).toBe(142_525_000);
      expect(deriveTour(state).activity.filter((row) => row.simulated)).toHaveLength(1);
    });
    and('a repeat returns the same state object', () => {
      expect(tourReducer(state, { type: 'receipt/simulate' })).toBe(state);
    });
  });

  scenario('undo removes exactly that event', () => {
    const state = run([
      { type: 'receipt/simulate' },
      { type: 'receipt/undo' },
      { type: 'receipt/undo' },
    ]);
    const view = deriveTour({ ...state, unit: 'sats' });
    then('the balance is €136,200 and 142,500,000 sats again', () => {
      expect(view.total).toBe('€136,200');
      expect(view.holdings[0]?.amount).toBe('142,500,000 sats');
      expect(view.activity.some((row) => row.simulated)).toBe(false);
    });
  });

  scenario('exit resets the tour to its opening state', () => {
    const state = run([
      { type: 'receipt/simulate' },
      { type: 'mask/toggle' },
      { type: 'unit/set', unit: 'sats' },
      { type: 'reset' },
    ]);
    then('nothing from the session remains', () => expect(state).toEqual(INITIAL_TOUR_STATE));
  });
});

feature('Afterlight tour: the balance mask', () => {
  const masked = run([{ type: 'receipt/simulate' }, { type: 'mask/toggle' }]);

  scenario('no personal amount survives in any derived string', () => {
    const view = deriveTour(masked);
    const personal = /136|114|22,200|142|1\.425|18,500|25,000|€20/;
    then('totals, holdings, activity and the chart summary carry no figures', () => {
      const strings = [
        view.total,
        view.marketChange,
        view.depositNote,
        view.chartSummary,
        ...view.holdings.flatMap((h) => [h.amount, h.fiat]),
        ...view.activity.flatMap((row) => [row.amount, row.fiat]),
      ];
      for (const text of strings) expect(text).not.toMatch(personal);
      expect(view.total).toBe(MASK);
    });
    and('the holdings and deposit answers are withheld with their payloads', () => {
      for (const question of ['holdings', 'deposit'] as const) {
        const answer = deriveTour({ ...masked, question }).answer;
        expect(answer.text).not.toMatch(personal);
        expect(answer.payload).toBe('Hidden');
      }
    });
    and('the spread stays readable because it is public market data', () => {
      const answer = deriveTour({ ...masked, question: 'spread' }).answer;
      expect(answer.text).toContain('€79,995');
      expect(answer.basis).toContain('public market figures');
    });
  });
});

feature('Afterlight tour: sources and filters', () => {
  scenario('the Activity filter does not reach a wallet history', () => {
    then('every event stays in the unfiltered list', () => {
      const view = deriveTour({ ...INITIAL_TOUR_STATE, filter: 'out' });
      expect(view.activity.every((row) => row.title === 'Sent')).toBe(true);
      expect(view.allActivity.filter((row) => row.asset === 'stx')).toHaveLength(1);
      expect(view.allActivity).toHaveLength(3);
    });
  });
  scenario('each answer names the right kind of source', () => {
    then('holdings cite two single-address wallet reads', () => {
      const answer = deriveTour(INITIAL_TOUR_STATE).answer;
      expect(answer.source).toBe('wallet-read');
      expect(answer.payload.match(/get_wallet_summary/g)).toHaveLength(2);
    });
    and('the deposit question before a deposit says there is none', () => {
      const answer = deriveTour({ ...INITIAL_TOUR_STATE, question: 'deposit' }).answer;
      expect(answer.text).toContain('No deposits in the last 30 days');
    });
    and('the spread is €10 from the sample book', () => {
      const answer = deriveTour({ ...INITIAL_TOUR_STATE, question: 'spread' }).answer;
      expect(answer.text).toContain('The spread is €10.');
      expect(answer.source).toBe('sample-book');
      const { bids, asks } = tourDepth();
      expect((asks[0]?.priceCents ?? 0) - (bids[0]?.priceCents ?? 0)).toBe(1000);
    });
  });

  scenario('activity filters split incoming from outgoing', () => {
    const base = run([{ type: 'receipt/simulate' }]);
    then('incoming holds three events and outgoing one', () => {
      expect(deriveTour({ ...base, filter: 'in' }).activity).toHaveLength(3);
      expect(deriveTour({ ...base, filter: 'out' }).activity.map((row) => row.title)).toEqual([
        'Sent',
      ]);
    });
    and('the history nets to the opening balance', () => {
      const net = deriveTour(INITIAL_TOUR_STATE)
        .activity.filter((row) => row.asset === 'btc')
        .reduce((sum, row) => sum + (row.direction === 'in' ? row.quantity : -row.quantity), 0);
      expect(net).toBe(142_500_000);
    });
  });
});

feature('Afterlight tour: integer formatting', () => {
  scenario('amounts never pass through a rounded float', () => {
    then('sats convert to BTC by integer division', () => {
      expect(formatBtcFromSats(0)).toBe('0');
      expect(formatBtcFromSats(1)).toBe('0.00000001');
      expect(formatBtcFromSats(142_525_000)).toBe('1.42525');
      expect(formatBtcFromSats(2_100_000_000_000_000)).toBe('21,000,000');
    });
    and('euro cents keep two decimals only when needed', () => {
      expect(formatEuroCents(13_620_000)).toBe('€136,200');
      expect(formatEuroCents(240_875)).toBe('€2,408.75');
      expect(formatEuroCents(-5)).toBe('−€0.05');
    });
  });
});

/** BTC at €90,000.00 and STX at €0.5123, as a price lookup would report them. */
const LIVE: TourMarket = {
  prices: {
    btcMicroEur: 90_000_000_000,
    stxMicroEur: 512_300,
    btcChangePercent: 1.5,
    stxChangePercent: -2.25,
    source: 'live',
  },
  history: null,
  book: null,
};

feature('Afterlight tour: sample balances at live prices', () => {
  scenario('every figure is the sample amount at the supplied price', () => {
    const view = deriveTour(INITIAL_TOUR_STATE, LIVE);
    then('1.425 BTC at €90,000 and 18,500 STX at €0.5123 total €137,727.55', () => {
      expect(view.holdings.map((h) => [h.amount, h.fiat])).toEqual([
        ['1.425 BTC', '€128,250'],
        ['18,500 STX', '€9,477.55'],
      ]);
      expect(view.totalCents).toBe(12_825_000 + 947_755);
      expect(view.total).toBe('€137,727.55');
    });
    and('the 24h change is the quote change, not the sample one', () => {
      expect(view.holdings.map((h) => h.changePercent)).toEqual([1.5, -2.25]);
    });
    and('the holdings answer says the prices are live', () => {
      expect(view.answer.text).toContain('worth €137,727.55 at live prices');
      expect(view.answer.basis).toContain('live EUR prices');
    });
  });

  scenario('the receipt and the activity values use the same price', () => {
    const state = run([
      { type: 'receipt/simulate' },
      { type: 'question/set', question: 'deposit' },
    ]);
    const view = deriveTour(state, LIVE);
    then('25,000 sats at €90,000 is €22.50 on every screen', () => {
      expect(view.depositNote).toBe('+€22.50 deposit, counted separately');
      expect(view.activity[0]?.fiat).toBe('+€22.50');
      expect(view.answer.text).toContain('deposit of €22.50 at the live price');
      expect(view.total).toBe('€137,750.05');
    });
  });

  scenario('the receipt is valued once, so every screen quotes the same cents', () => {
    // At €90,001.07 the whole balance and the opening balance round so that
    // their difference is €22.51, while 25,000 sats alone is worth €22.50.
    const market: TourMarket = {
      ...LIVE,
      prices: { ...LIVE.prices, btcMicroEur: 90_001_070_000 },
    };
    const state = run([
      { type: 'receipt/simulate' },
      { type: 'question/set', question: 'deposit' },
    ]);
    const view = deriveTour(state, market);
    const opening = deriveTour(INITIAL_TOUR_STATE, market);
    then('the note, the activity row, the answer and the total move all say €22.50', () => {
      expect(view.depositNote).toBe('+€22.50 deposit, counted separately');
      expect(view.activity[0]?.fiat).toBe('+€22.50');
      expect(view.answer.text).toContain('deposit of €22.50');
      expect(view.totalCents - opening.totalCents).toBe(2_250);
    });
  });

  scenario('the chart ends on the total whatever the price', () => {
    const view = deriveTour(INITIAL_TOUR_STATE, LIVE);
    then('the last chart point is the total', () => {
      expect(view.seriesCents.at(-1)).toBe(view.totalCents);
      expect(view.historySource).toBe('sample');
    });
  });

  scenario('a real history prices each chart step', () => {
    const market: TourMarket = {
      ...LIVE,
      // The last history step is replaced by the current prices.
      history: {
        btcMicroEur: [80_000_000_000, 85_000_000_000, 89_000_000_000],
        stxMicroEur: [500_000, 510_000, 520_000],
      },
    };
    const view = deriveTour(INITIAL_TOUR_STATE, market);
    then('each step is the opening balance at that moment, and the last is now', () => {
      expect(view.seriesCents).toEqual([
        11_400_000 + 925_000,
        12_112_500 + 943_500,
        view.totalCents,
      ]);
      expect(view.historySource).toBe('live');
    });
    and('the market change compares the first step with now', () => {
      const delta = view.totalCents - (11_400_000 + 925_000);
      expect(view.marketChange).toContain(`+${formatEuroCents(delta)}`);
      expect(view.marketUp).toBe(true);
    });
  });

  scenario('no market data means the sample, figure for figure', () => {
    then('the default market is the sample market', () => {
      expect(deriveTour(INITIAL_TOUR_STATE)).toEqual(deriveTour(INITIAL_TOUR_STATE, SAMPLE_MARKET));
      expect(deriveTour(INITIAL_TOUR_STATE).prices).toBe(SAMPLE_PRICES);
      expect(deriveTour(INITIAL_TOUR_STATE).total).toBe('€136,200');
    });
  });
});

feature('Afterlight tour: integer money at any price', () => {
  scenario('values round half up in integer arithmetic', () => {
    then('a third of a cent rounds down and a half rounds up', () => {
      expect(valueCents(1, 3_333, 1)).toBe(0);
      expect(valueCents(1, 5_000, 1)).toBe(1);
      expect(valueCents(1, 15_000, 1)).toBe(2);
    });
    and('large balances at large prices do not drift', () => {
      expect(valueCents(2_100_000_000_000_000, 123_456_789_012, 100_000_000)).toBe(
        259_259_256_925_200
      );
      expect(valueCents(3, 100_000, 1)).toBe(30);
    });
  });
  scenario('prices keep sub-cent precision below €10', () => {
    then('STX shows up to four decimals and BTC shows cents', () => {
      expect(formatEuroPrice(512_300)).toBe('€0.5123');
      expect(formatEuroPrice(1_200_000)).toBe('€1.20');
      expect(formatEuroPrice(345_000)).toBe('€0.345');
      expect(formatEuroPrice(90_123_456_789)).toBe('€90,123.46');
      expect(formatEuroPrice(80_000_000_000)).toBe('€80,000');
    });
  });
});

feature('Afterlight tour: the book and candles follow the price', () => {
  scenario('the sample book sits €5 either side of the price in use', () => {
    const book = sampleBook(LIVE.prices.btcMicroEur);
    then('bid €89,995, ask €90,005, spread €10', () => {
      expect(book.bestBidCents).toBe(8_999_500);
      expect(book.bestAskCents).toBe(9_000_500);
      expect(book.source).toBe('sample');
      const answer = deriveTour({ ...INITIAL_TOUR_STATE, question: 'spread' }, LIVE).answer;
      expect(answer.text).toBe(
        'The highest bid is €89,995. The lowest ask is €90,005. The spread is €10.'
      );
      expect(answer.source).toBe('sample-book');
    });
    and('at the sample price it is the original book', () => {
      expect(sampleBook(SAMPLE_PRICES.btcMicroEur).bids).toEqual(tourDepth().bids);
      expect(tourDepth().bids[0]?.priceCents).toBe(7_999_500);
    });
  });

  scenario('a live book answers the spread question', () => {
    const live: TourBook = {
      bestBidCents: 8_999_012,
      bestAskCents: 9_000_062,
      bids: [{ priceCents: 8_999_012, cumulativeSats: 50_000_000 }],
      asks: [{ priceCents: 9_000_062, cumulativeSats: 20_000_000 }],
      source: 'live',
    };
    const view = deriveTour({ ...INITIAL_TOUR_STATE, question: 'spread' }, { ...LIVE, book: live });
    then('the answer quotes the live top of book and names Kraken', () => {
      expect(view.answer.text).toBe(
        'The highest bid is €89,990.12. The lowest ask is €90,000.62. The spread is €10.50.'
      );
      expect(view.answer.source).toBe('live-book');
      expect(view.answer.basis).toContain('live Kraken BTC/EUR order book');
      expect(view.book).toBe(live);
    });
  });

  scenario('sample candles end on the price in use', () => {
    then('the last close is the BTC price and the shape scales with it', () => {
      expect(tourCandles('day').at(-1)?.close).toBe(80_000);
      expect(tourCandles('day', LIVE.prices.btcMicroEur).at(-1)?.close).toBeCloseTo(90_000, 6);
      const first = tourCandles('day', LIVE.prices.btcMicroEur)[0];
      expect(first?.open).toBeCloseTo(78_050 * 1.125, 6);
    });
  });
});
