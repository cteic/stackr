import type { NftCardMedia } from '@stackr/features';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NftMedia } from './nft-media';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderWithQuery(node: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

function makeMedia(overrides: Partial<NftCardMedia>): NftCardMedia {
  return {
    kind: 'text',
    url: 'https://ord.example/content/1',
    contentType: 'text/plain',
    previewUrl: null,
    textPreview: null,
    ...overrides,
  };
}

describe('NftMedia text and HTML previews', () => {
  it('renders inline plain-text previews safely without QueryClientProvider', () => {
    render(
      <NftMedia
        media={makeMedia({ textPreview: 'Hello <b>Bitcoin</b>' })}
        mode="full"
        alt="Text inscription"
      />
    );
    expect(screen.getByText('Hello <b>Bitcoin</b>')).toBeTruthy();
    expect(document.querySelector('b')).toBeNull();
  });

  it('shows a truncation notice in full mode when a remote text preview is truncated', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ text: 'trimmed text body', truncated: true }))
    );

    renderWithQuery(
      <NftMedia
        media={makeMedia({ previewUrl: '/api/ordinals/content/sample' })}
        mode="full"
        alt="Truncated note"
      />
    );

    expect(await screen.findByText('trimmed text body')).toBeTruthy();
    expect(screen.getByText('Preview truncated')).toBeTruthy();
  });

  it('falls back to a TEXT placeholder when no same-origin preview URL exists', () => {
    render(<NftMedia media={makeMedia({})} mode="thumbnail" alt="Remote text" />);
    expect(screen.getByText('TEXT')).toBeTruthy();
  });

  it('refuses non-https URLs in full HTML mode', () => {
    render(
      <NftMedia
        media={makeMedia({
          kind: 'html',
          url: 'javascript:alert(1)',
          contentType: 'text/html',
        })}
        mode="full"
        alt="Unsafe HTML"
      />
    );
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getByText('No preview')).toBeTruthy();
  });
});
