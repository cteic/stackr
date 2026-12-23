import { SWAPPED_CHECKOUT_TIMEOUT_MS } from '@/lib/swapped-ramp';
import { walletsAtom } from '@/lib/wallet-store';
import type { Wallet } from '@stackr/models';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function sentBody(fetchMock: ReturnType<typeof stubRoute>, call = 0): unknown {
  const body = fetchMock.mock.calls[call]?.[1]?.body;
  return typeof body === 'string' ? JSON.parse(body) : undefined;
}

const pressContinue = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Continue to Swapped' }));

beforeEach(() => {
  query = '';
  store.set(walletsAtom, []);
});

afterEach(() => {
  vi.useRealTimers();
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
    let attempts = 0;
    const fetchMock = stubRoute(() => {
      attempts += 1;
      if (attempts === 1) throw new Error('offline');
      return Response.json({ mode: 'live', url: SIGNED_URL });
    });
    render(<BuyPage />);
    when('Continue is pressed while offline', pressContinue);
    await screen.findByRole('alert');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        false
      )
    );
    when('Continue is pressed again', pressContinue);
    const frame = await screen.findByTitle('Buy crypto with Swapped');
    then('a second request was sent and its checkout is framed', () => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(frame.getAttribute('src')).toBe(SIGNED_URL);
    });
  });

  scenario('a request that stalls times out and can be retried', async () => {
    given('a tracked Bitcoin wallet', () => store.set(walletsAtom, [BTC_COLD]));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
      )
    );
    render(<BuyPage />);
    when('Continue is pressed and no answer comes', pressContinue);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SWAPPED_CHECKOUT_TIMEOUT_MS);
    });
    vi.useRealTimers();
    then('the page reports a failure and Continue is enabled again', () => {
      expect(screen.getByRole('alert').textContent).toContain('could not be opened');
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        false
      );
    });
  });

  scenario('changing the wallet while a request is open drops its answer', async () => {
    given('two tracked Bitcoin wallets', () => store.set(walletsAtom, [BTC_COLD, BTC_HOT]));
    const answers: Array<(response: Response) => void> = [];
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Promise<Response>((resolve) => {
          answers.push(resolve);
        })
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<BuyPage />);
    when('Continue is pressed for the first wallet, then the second is picked', () => {
      pressContinue();
      fireEvent.click(screen.getByRole('radio', { name: /Hot wallet/ }));
    });
    await act(async () => {
      answers[0]?.(Response.json({ mode: 'live', url: SIGNED_URL }));
      await Promise.resolve();
    });
    then('the first answer is not framed and Continue is ready', () => {
      expect(screen.queryByTitle('Buy crypto with Swapped')).toBeNull();
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        false
      );
    });
    when('Continue is pressed again', pressContinue);
    await act(async () => {
      answers[1]?.(Response.json({ mode: 'live', url: SIGNED_URL }));
      await Promise.resolve();
    });
    await screen.findByTitle('Buy crypto with Swapped');
    then('the checkout is for the second wallet', () => {
      expect(sentBody(fetchMock, 1)).toEqual({ asset: 'BTC_BITCOIN', address: BTC_HOT.address });
      expect(screen.getByText(/Delivering .* to Hot wallet/)).toBeTruthy();
    });
  });

  scenario('an open checkout keeps naming the address it was made for', async () => {
    given('a tracked Bitcoin wallet', () => store.set(walletsAtom, [BTC_COLD]));
    stubRoute(() => Response.json({ mode: 'live', url: SIGNED_URL }));
    render(<BuyPage />);
    when('Continue is pressed', pressContinue);
    await screen.findByTitle('Buy crypto with Swapped');
    when('the wallet is then removed from the list', () => act(() => store.set(walletsAtom, [])));
    then('the caption still names it', () =>
      expect(screen.getByText(/Delivering .* to Cold storage/)).toBeTruthy()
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

  scenario('a second link to another untracked address is not chosen for the visitor', () => {
    const first = '0x52908400098527886e0f7030069857d2e4169ee7';
    const second = '0x8617e340b3d01fa5f11f306f4090fd50e238070d';
    given('a link for ETH to an untracked address, which the visitor picks', () => {
      query = `asset=ETH_ETHEREUM&address=${first}`;
    });
    const view = render(<BuyPage />);
    fireEvent.click(screen.getByRole('radio', { name: /Address from your link/ }));
    when('the same page gets a link to a different untracked address', () => {
      query = `asset=ETH_ETHEREUM&address=${second}`;
      view.rerender(<BuyPage />);
    });
    then('the new address is listed but not selected, and Continue is disabled', () => {
      expect(screen.getByText(second)).toBeTruthy();
      expect(screen.getByRole('radio', { name: /Address from your link/ })).toHaveProperty(
        'checked',
        false
      );
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        true
      );
    });
  });

  scenario('a Solana link that differs from a tracked address only by case is untracked', () => {
    const tracked: Wallet = {
      id: '33333333-3333-4333-8333-333333333333',
      label: 'Solana main',
      chain: 'sol',
      address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const linkedAddress = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1V';
    given('a tracked Solana wallet and a link whose address changes one letter case', () => {
      store.set(walletsAtom, [tracked]);
      query = `asset=SOL_SOLANA&address=${linkedAddress}`;
    });
    when('the page opens', () => render(<BuyPage />));
    then('the linked address is offered with the warning and nothing is selected', () => {
      expect(screen.getByText(linkedAddress)).toBeTruthy();
      expect(screen.getByText(/Check it is yours/)).toBeTruthy();
      expect(screen.getByRole('radio', { name: /Solana main/ })).toHaveProperty('checked', false);
      expect(screen.getByRole('button', { name: 'Continue to Swapped' })).toHaveProperty(
        'disabled',
        true
      );
    });
  });

  scenario('an Ethereum link in another checksum case still matches the tracked wallet', () => {
    const tracked: Wallet = {
      id: '44444444-4444-4444-8444-444444444444',
      label: 'Ether main',
      chain: 'eth',
      address: '0x52908400098527886E0F7030069857D2E4169EE7',
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    given('a tracked Ethereum wallet and a link to it in lower case', () => {
      store.set(walletsAtom, [tracked]);
      query = `asset=ETH_ETHEREUM&address=${tracked.address.toLowerCase()}`;
    });
    when('the page opens', () => render(<BuyPage />));
    then('the tracked wallet is selected with no warning', () => {
      expect(screen.getByRole('radio', { name: /Ether main/ })).toHaveProperty('checked', true);
      expect(screen.queryByText(/Check it is yours/)).toBeNull();
    });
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
