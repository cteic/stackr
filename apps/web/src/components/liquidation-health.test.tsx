import { describe as feature, it as scenario, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { bdd } from '../lib/bdd';
import type { HealthPosition } from '@stackr/models';

const { given, when, then } = bdd;

const useHealthPositionsMock = vi.fn();

vi.mock('@stackr/queries', () => ({
  useHealthPositions: (...args: unknown[]) => useHealthPositionsMock(...args),
}));

import { LiquidationHealth } from './liquidation-health';

afterEach(() => {
  cleanup();
  useHealthPositionsMock.mockReset();
});

const POSITION: HealthPosition = {
  chain: 'eth',
  protocol: 'aave-v3',
  address: '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
  collateralValueUsd: 1000,
  debtValueUsd: 500,
  liquidationRisk: 0.5,
  native: { healthFactor: 2 },
  oracle: 'chainlink',
  updatedAt: '2026-07-05T00:00:00.000Z',
};

feature('liquidation health', () => {
  scenario('a failed read with no positions shows an error, not a false "no positions"', () => {
    given('every adapter read failed and none returned a position', () => {
      useHealthPositionsMock.mockReturnValue({
        zestV2Positions: [],
        positions: [],
        isLoading: false,
        isFetching: false,
        isError: true,
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<LiquidationHealth addressesByChain={{}} />));
    then('it surfaces the failure alone, without a redundant empty-state message', () => {
      expect(screen.getByRole('alert').textContent).toMatch(/couldn't check lending positions/i);
      expect(screen.queryByText(/no lending positions/i)).toBeNull();
    });
  });

  scenario('a partial failure shows positions alongside an incompleteness warning', () => {
    given('one adapter failed but another returned a position', () => {
      useHealthPositionsMock.mockReturnValue({
        zestV2Positions: [],
        positions: [POSITION],
        isLoading: false,
        isFetching: false,
        isError: true,
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<LiquidationHealth addressesByChain={{}} />));
    then('the position is shown next to a warning that results may be incomplete', () => {
      expect(screen.getByRole('alert').textContent).toMatch(/may be incomplete/i);
      expect(screen.getByText('Aave v3')).toBeTruthy();
    });
  });

  scenario('no error and no positions still reads as genuinely empty', () => {
    given('every adapter succeeded and found nothing', () => {
      useHealthPositionsMock.mockReturnValue({
        zestV2Positions: [],
        positions: [],
        isLoading: false,
        isFetching: false,
        isError: false,
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<LiquidationHealth addressesByChain={{}} />));
    then('it shows the plain empty state with no error callout', () => {
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText('No lending positions detected')).toBeTruthy();
    });
  });

  scenario('a current Zest loan is visible without inventing values or risk', () => {
    given('the V2 vault detects a loan, even though no priced adapter found a position', () => {
      useHealthPositionsMock.mockReturnValue({
        positions: [],
        zestV2Positions: [
          {
            address: 'SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7',
            collateralAssetCount: 1,
            debtAssetCount: 1,
          },
        ],
        isLoading: false,
        isFetching: false,
        isError: false,
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<LiquidationHealth addressesByChain={{}} />));
    then('the loan appears with an explicit coverage limit and no empty-state message', () => {
      expect(screen.getByText('Zest V2')).toBeTruthy();
      expect(screen.getByText('Loan detected')).toBeTruthy();
      expect(screen.getByText(/liquidation risk and alerts aren’t available/i)).toBeTruthy();
      expect(screen.queryByText(/no lending positions/i)).toBeNull();
      expect(screen.queryByText(/\$0\.00/)).toBeNull();
    });
  });
});
