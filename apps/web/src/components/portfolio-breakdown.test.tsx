import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, describe as feature, it as scenario } from 'vitest';

import { bdd } from '../lib/bdd';
import { PortfolioBreakdown } from './portfolio-breakdown';

const { given, when, then } = bdd;

afterEach(cleanup);

feature('portfolio breakdown', () => {
  scenario('chain bar segments source their color from theme tokens, not hardcoded hex', () => {
    given('a single-chain allocation', () => {});
    const rendered = when('the allocation bar renders', () =>
      render(
        <PortfolioBreakdown
          allocations={[{ key: 'btc', label: 'BTC', fiatValue: 600, percentage: 60 }]}
          currency="usd"
        />
      )
    );
    then('the BTC segment uses the bg-chain-btc token class, not an inline color', () => {
      const segment = rendered.container.querySelector('.bg-chain-btc');
      expect(segment).toBeTruthy();
      expect(segment?.getAttribute('style')).not.toMatch(/background-color/i);
    });
  });

  scenario('cash and gold get their own labelled segments', () => {
    const rendered = when('a mixed allocation renders', () =>
      render(
        <PortfolioBreakdown
          allocations={[
            { key: 'btc', label: 'BTC', fiatValue: 600, percentage: 60 },
            { key: 'cash', label: 'Cash', fiatValue: 300, percentage: 30 },
            { key: 'gold', label: 'Gold', fiatValue: 100, percentage: 10 },
          ]}
          currency="usd"
        />
      )
    );
    then('each class has a segment and a legend entry', () => {
      expect(rendered.container.querySelector('.bg-asset-cash')).toBeTruthy();
      expect(rendered.container.querySelector('.bg-asset-gold')).toBeTruthy();
      expect(rendered.getByText('Cash 30.0%')).toBeTruthy();
      expect(rendered.getByText('Gold 10.0%')).toBeTruthy();
    });
  });
});
