// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BuyLink } from './buy-link.js';

afterEach(() => {
  cleanup();
});

const ETH_ADDRESS = '0x52908400098527886e0f7030069857d2e4169ee7';

describe('BuyLink', () => {
  it('opens the stackr.ie checkout for this address in a new tab', () => {
    render(<BuyLink chain="eth" address={ETH_ADDRESS} />);
    const link = screen.getByRole('link', { name: 'Buy with card' });
    expect(link.getAttribute('href')).toBe(
      `https://stackr.ie/buy?asset=ETH_ETHEREUM&address=${ETH_ADDRESS}`
    );
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('says the address leaves the extension', () => {
    render(<BuyLink chain="eth" address={ETH_ADDRESS} />);
    expect(screen.getByText(/sends it this address/)).toBeTruthy();
  });

  it('shows nothing on a chain Swapped does not sell', () => {
    const { container } = render(
      <BuyLink chain="stx" address="SP2J6ZY48GV1EZ5V2V5RB9MP66SW86PYKKNRV9EJ7" />
    );
    expect(container.innerHTML).toBe('');
  });
});
