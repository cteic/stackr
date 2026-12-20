import type { NftAsset } from '@stackr/models';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, describe as feature, it as scenario, vi } from 'vitest';

import { bdd } from '../lib/bdd';
import { DEMO_BTC_ADDRESS, DEMO_STX_ADDRESS } from '../lib/demo-portfolio';
import { Collectibles } from './collectibles';

const { given, when, then } = bdd;

const useNftHoldingsMock = vi.fn();

vi.mock('@stackr/queries', () => ({
  useNftHoldings: (...args: unknown[]) => useNftHoldingsMock(...args),
}));

afterEach(() => {
  cleanup();
  useNftHoldingsMock.mockReset();
  vi.unstubAllGlobals();
});

const ASSET: NftAsset = {
  chain: 'stx',
  protocol: 'sip9',
  contractId: 'SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173.the-explorer-guild',
  tokenId: '42',
  name: 'Explorer Guild #42',
  media: { url: 'https://example.com/42.png', contentType: 'image/png' },
  owner: 'SP2X0TZ59D5SZ8ACQ6YMCHHNR2ZN51Z32E2CJ173',
};

function renderWithQuery(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

feature('collectibles', () => {
  scenario('a failed read with no assets shows an error, not a false "no collectibles"', () => {
    given('every chain read failed and none returned an asset', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [],
        isLoading: false,
        isFetching: false,
        isError: true,
        failedProtocols: ['ordinal'],
        unavailableProtocols: [],
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<Collectibles addressesByChain={{}} />));
    then('it surfaces the failure instead of "No collectibles found"', () => {
      expect(screen.getByRole('alert').textContent).toMatch(/couldn't load bitcoin ordinals/i);
      expect(screen.queryByText('No collectibles found')).toBeNull();
    });
  });

  scenario('a partial failure shows assets alongside an incompleteness warning', () => {
    given('one chain failed but another returned an asset', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [ASSET],
        isLoading: false,
        isFetching: false,
        isError: true,
        failedProtocols: ['ordinal'],
        unavailableProtocols: [],
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<Collectibles addressesByChain={{}} />));
    then('the asset is shown next to a warning that results may be incomplete', () => {
      expect(screen.getByRole('alert').textContent).toMatch(/may be incomplete/i);
      expect(screen.getByText('Explorer Guild #42')).toBeTruthy();
    });
  });

  scenario('an unconfigured Ordinals indexer is a quiet note, not an error', () => {
    given('Stacks NFTs loaded and no Ordinals indexer is configured', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [ASSET],
        isLoading: false,
        isFetching: false,
        isError: false,
        failedProtocols: [],
        unavailableProtocols: ['ordinal'],
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<Collectibles addressesByChain={{}} />));
    then('the Stacks NFT shows with a neutral note and no error callout', () => {
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText('Explorer Guild #42')).toBeTruthy();
      expect(
        screen.getByText('Bitcoin Ordinals are not shown: no indexer is configured.')
      ).toBeTruthy();
    });
  });

  scenario('no error and no assets still reads as genuinely empty', () => {
    given('every chain read succeeded and found nothing', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [],
        isLoading: false,
        isFetching: false,
        isError: false,
        failedProtocols: [],
        unavailableProtocols: [],
        refresh: vi.fn(),
      });
    });
    when('the card renders', () => render(<Collectibles addressesByChain={{}} />));
    then('it shows the plain empty state with no error callout', () => {
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByText('No collectibles found')).toBeTruthy();
    });
  });

  scenario('opening an audio inscription gives it a player', () => {
    given('a Bitcoin wallet that holds an audio inscription', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [
          {
            ...ASSET,
            chain: 'btc',
            protocol: 'ordinal',
            name: 'Inscription 1234',
            media: { url: 'https://example.com/song', contentType: 'audio/mpeg' },
          },
        ],
        isLoading: false,
        isFetching: false,
        isError: false,
        failedProtocols: [],
        unavailableProtocols: [],
        refresh: vi.fn(),
      });
      render(<Collectibles addressesByChain={{}} />);
      expect(document.querySelector('audio')).toBeNull();
    });
    when('its card is opened', () => {
      fireEvent.click(screen.getByRole('button', { name: 'View Inscription 1234' }));
    });
    then('the dialog plays it with controls', () => {
      expect(screen.getByRole('dialog', { name: 'Inscription 1234' })).toBeTruthy();
      const player = document.querySelector('audio');
      expect(player?.getAttribute('src')).toBe('https://example.com/song');
      expect(player?.controls).toBe(true);
    });
  });

  scenario(
    'text and JSON inscriptions render safe plain-text previews in card and modal',
    async () => {
      const inscriptionId = `${'b'.repeat(64)}i0`;
      given('a Bitcoin wallet holding a JSON inscription with HTML-like text', () => {
        vi.stubGlobal(
          'fetch',
          vi.fn(async () =>
            Response.json({
              text: '{"p":"brc-20","note":"<script>alert(1)</script>"}',
              truncated: false,
            })
          )
        );
        useNftHoldingsMock.mockReturnValue({
          assets: [
            {
              ...ASSET,
              chain: 'btc',
              protocol: 'ordinal',
              contractId: 'ordinals',
              tokenId: inscriptionId,
              name: 'Inscription 5000',
              media: {
                url: `https://ord.example/content/${inscriptionId}`,
                contentType: 'application/json',
                previewUrl: `/api/ordinals/content/${inscriptionId}`,
              },
            },
          ],
          isLoading: false,
          isFetching: false,
          isError: false,
          failedProtocols: [],
          unavailableProtocols: [],
          refresh: vi.fn(),
        });
        renderWithQuery(<Collectibles addressesByChain={{}} />);
      });
      await when('the preview loads and the card is opened', async () => {
        expect(await screen.findByText(/"p": "brc-20"/)).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'View Inscription 5000' }));
      });
      then('the modal displays the formatted plain text without injecting script elements', () => {
        const dialog = screen.getByRole('dialog', { name: 'Inscription 5000' });
        expect(dialog.textContent).toContain('<script>alert(1)</script>');
        expect(dialog.querySelector('script')).toBeNull();
      });
    }
  );

  scenario('opening an HTML inscription renders a strictly sandboxed iframe in the modal', () => {
    given('a Bitcoin wallet holding an HTML inscription', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [
          {
            ...ASSET,
            chain: 'btc',
            protocol: 'ordinal',
            contractId: 'ordinals',
            tokenId: `${'c'.repeat(64)}i0`,
            name: 'Inscription 9001',
            media: {
              url: 'https://ord.example/content/html-art',
              contentType: 'text/html',
            },
          },
        ],
        isLoading: false,
        isFetching: false,
        isError: false,
        failedProtocols: [],
        unavailableProtocols: [],
        refresh: vi.fn(),
      });
      render(<Collectibles addressesByChain={{}} />);
      expect(document.querySelector('iframe')).toBeNull();
      expect(screen.getByText('HTML')).toBeTruthy();
    });
    when('its card is opened', () => {
      fireEvent.click(screen.getByRole('button', { name: 'View Inscription 9001' }));
    });
    then('the dialog renders an iframe with empty sandbox and no-referrer policy', () => {
      const dialog = screen.getByRole('dialog', { name: 'Inscription 9001' });
      const frame = dialog.querySelector('iframe');
      expect(frame?.getAttribute('src')).toBe('https://ord.example/content/html-art');
      expect(frame?.getAttribute('sandbox')).toBe('');
      expect(frame?.getAttribute('referrerpolicy')).toBe('no-referrer');
    });
  });

  scenario('a demo portfolio shows labelled demo collectibles without reading the network', () => {
    given('only demo wallets are tracked, so there are no live addresses', () => {
      useNftHoldingsMock.mockReturnValue({
        assets: [],
        isLoading: false,
        isFetching: false,
        isError: false,
        failedProtocols: [],
        unavailableProtocols: [],
        refresh: vi.fn(),
      });
    });
    when('the card renders with the demo Stacks and Bitcoin wallets', () =>
      render(
        <Collectibles
          addressesByChain={{}}
          demoWallets={[
            { chain: 'stx', address: DEMO_STX_ADDRESS },
            { chain: 'btc', address: DEMO_BTC_ADDRESS },
          ]}
        />
      )
    );
    then('each demo collectible is marked Demo and no live read is requested', () => {
      expect(useNftHoldingsMock).toHaveBeenCalledWith({});
      expect(screen.getByText('Demo · Explorer #7')).toBeTruthy();
      expect(screen.getByText('Demo · Inscription 1')).toBeTruthy();
      expect(screen.getAllByText('Demo', { exact: true })).toHaveLength(3);
      expect(
        screen.getByText('Demo collectibles are samples. They are not on chain.')
      ).toBeTruthy();
      expect(screen.queryByText('No collectibles found')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull();
      const images = document.querySelectorAll('img');
      expect(images).toHaveLength(3);
      for (const img of images) {
        expect(img.getAttribute('src')?.startsWith('data:image/svg+xml')).toBe(true);
      }
    });
  });
});
