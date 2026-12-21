import { expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../bdd';
import {
  deriveTour,
  formatBtcFromSats,
  formatEuroCents,
  INITIAL_TOUR_STATE,
  MASK,
  tourDepth,
  tourReducer,
  type TourAction,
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
