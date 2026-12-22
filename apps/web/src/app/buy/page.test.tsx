import { walletsAtom } from '@/lib/wallet-store';
import type { Wallet } from '@stackr/models';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getDefaultStore } from 'jotai';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../../lib/bdd';
import BuyPage from './page';

const { given, when, then, and } = bdd;

let query = '';
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(query),
}));

vi.mock('@/components/narrow-page', () => ({
  NarrowPage: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));

const store = getDefaultStore();

const BTC_COLD: Wallet = {
  id: '11111111-1111-4111-8111-111111111111',
  label: 'Cold storage',
  chain: 'btc',
  address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const BTC_HOT: Wallet = {
  id: '22222222-2222-4222-8222-222222222222',
  label: 'Hot wallet',
  chain: 'btc',
  address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  createdAt: '2026-01-01T00:00:00.000Z',
};
const SIGNED_URL =
  'https://widget.swapped.com/?apiKey=pk_live_x&currencyCode=BTC_BITCOIN&walletAddress=bc1q&signature=abc';

function stubRoute(response: () => Response) {
  const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response());
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof stubRoute>): unknown {
  const body = fetchMock.mock.calls[0]?.[1]?.body;
  return typeof body === 'string' ? JSON.parse(body) : undefined;
}

const pressContinue = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Swapped' }));

beforeEach(() => {
  query = '';
  store.set(walletsAtom, []);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

feature('buy page', () => {
  scenario('buying BTC opens the Swapped checkout for the chosen address', async () => {
    given('two tracked Bitcoin wallets', () => store.set(walletsAtom, [BTC_COLD, BTC_HOT]));
    const fetchMock = stubRoute(() => Response.json({ mode: 'live', url: SIGNED_URL }));
    render(<BuyPage />);

    when('the second wallet is picked and Continue is pressed', () => {
      fireEvent.click(screen.getByRole('radio', { name: /Hot wallet/ }));
      pressContinue();
    });

    const frame = await screen.findByTitle('Buy crypto with Swapped');
    then('the signed URL is framed with camera and payment allowed', () => {
      expect(frame.getAttribute('src')).toBe(SIGNED_URL);
      expect(frame.getAttribute('allow')).toContain('camera');
      expect(frame.getAttribute('allow')).toContain('payment');
    });
    and('only the asset and that one address were sent', () =>
      expect(sentBody(fetchMock)).toEqual({ asset: 'BTC_BITCOIN', address: BTC_HOT.address })
    );
  });

  scenario('the first matching wallet is the default destination', () => {
    given('two tracked Bitcoin wallets', () => store.set(walletsAtom, [BTC_COLD, BTC_HOT]));
    when('the page opens', () => render(<BuyPage />));
    then('the first one is selected', () => {
      expect(screen.getByRole('radio', { name: /Cold storage/ })).toHaveProperty('checked', true);
      expect(screen.getByRole('radio', { name: /Hot wallet/ })).toHaveProperty('checked', false);
    });
  });

  scenario('an asset with no matching wallet asks for one and cannot continue', () => {
    given('only a Bitcoin wallet is tracked', () => store.set(walletsAtom, [BTC_COLD]));
    render(<BuyPage />);
    when('SOL is chosen', () => fireEvent.click(screen.getByRole('button', { name: 'SOL' })));
    then('the page links to adding a Solana wallet', () =>
      expect(screen.getByRole('link', { name: 'Add a Solana wallet' }).getAttribute('href')).toBe(
        '/wallet/add'
      )
    );
    and('Continue is disabled', () =>
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        true
      )
    );
  });

  scenario('a deployment without Swapped keys opens the demo checkout', async () => {
    given('a tracked Bitcoin wallet', () => store.set(walletsAtom, [BTC_COLD]));
    stubRoute(() => Response.json({ mode: 'demo' }));
    render(<BuyPage />);
    when('Continue is pressed', pressContinue);
    const notice = await screen.findByText(/No payment is taken and no crypto is sent/);
    then('the demo is shown for that wallet and nothing is framed', () => {
      expect(notice).toBeTruthy();
      expect(screen.getByText(BTC_COLD.address)).toBeTruthy();
      expect(screen.queryByTitle('Buy crypto with Swapped')).toBeNull();
    });
    when('Start over is pressed', () =>
      fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    );
    then('the asset and wallet choice is back', () =>
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toBeTruthy()
    );
  });

  scenario('a URL that is not on a Swapped host is never framed', async () => {
    given('a tracked Bitcoin wallet', () => store.set(walletsAtom, [BTC_COLD]));
    stubRoute(() => Response.json({ mode: 'live', url: 'https://evil.example/?apiKey=x' }));
    render(<BuyPage />);
    when('Continue is pressed', pressContinue);
    const alert = await screen.findByRole('alert');
    then('the page reports a failure instead', () => {
      expect(alert.textContent).toContain('could not be opened');
      expect(screen.queryByTitle('Buy crypto with Swapped')).toBeNull();
    });
  });

  scenario('a failed request can be retried', async () => {
    given('a tracked Bitcoin wallet', () => store.set(walletsAtom, [BTC_COLD]));
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      })
    );
    render(<BuyPage />);
    when('Continue is pressed while offline', pressContinue);
    await screen.findByRole('alert');
    then('Continue is enabled again', async () =>
      waitFor(() =>
        expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
          'disabled',
          false
        )
      )
    );
  });

  scenario('a link from the extension offers its address but does not choose it', async () => {
    const linkedAddress = '0x52908400098527886e0f7030069857d2e4169ee7';
    given('a link for ETH to an address this browser does not track', () => {
      query = `asset=ETH_ETHEREUM&address=${linkedAddress}`;
    });
    const fetchMock = stubRoute(() => Response.json({ mode: 'demo' }));
    when('the page opens', () => render(<BuyPage />));
    then('ETH is the chosen asset and the address is listed with a warning', () => {
      expect(screen.getByRole('button', { name: 'ETH' }).getAttribute('aria-pressed')).toBe('true');
      expect(screen.getByText(linkedAddress)).toBeTruthy();
      expect(screen.getByText(/Check it is yours/)).toBeTruthy();
    });
    and('nothing is selected, so Continue is disabled', () => {
      expect(screen.getByRole('radio', { name: /Address from your link/ })).toHaveProperty(
        'checked',
        false
      );
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        true
      );
    });
    when('the visitor picks the linked address and continues', () => {
      fireEvent.click(screen.getByRole('radio', { name: /Address from your link/ }));
      pressContinue();
    });
    await screen.findByText(/No payment is taken/);
    then('that address is the one sent', () =>
      expect(sentBody(fetchMock)).toEqual({ asset: 'ETH_ETHEREUM', address: linkedAddress })
    );
  });

  scenario('a link to an address already tracked selects that wallet with no warning', () => {
    given('two tracked Bitcoin wallets and a link to the second', () => {
      store.set(walletsAtom, [BTC_COLD, BTC_HOT]);
      query = `asset=BTC_BITCOIN&address=${BTC_HOT.address}`;
    });
    when('the page opens', () => render(<BuyPage />));
    then('the second wallet is selected and there is no warning', () => {
      expect(screen.getByRole('radio', { name: /Hot wallet/ })).toHaveProperty('checked', true);
      expect(screen.queryByText(/Check it is yours/)).toBeNull();
      expect(screen.queryByRole('radio', { name: /Address from your link/ })).toBeNull();
    });
  });

  scenario('a link with an address from the wrong chain is ignored', () => {
    given('a link for BTC carrying an Ethereum address', () => {
      store.set(walletsAtom, [BTC_COLD]);
      query = 'asset=BTC_BITCOIN&address=0x52908400098527886e0f7030069857d2e4169ee7';
    });
    when('the page opens', () => render(<BuyPage />));
    then('only the tracked wallet is offered', () => {
      expect(screen.getAllByRole('radio')).toHaveLength(1);
      expect(screen.getByRole('radio', { name: /Cold storage/ })).toHaveProperty('checked', true);
    });
  });
});
