import type { NftAsset } from '@stackr/models';
import { describe, expect, it } from 'vitest';

import {
  classifyNftMediaKind,
  createNftCardView,
  nftMediaPlayback,
} from './create-nft-card-view.js';

function assetWith(contentType: string | undefined, overrides: Partial<NftAsset> = {}): NftAsset {
  return {
    chain: 'stx',
    protocol: 'sip9',
    contractId: 'SP000.collection',
    tokenId: '1',
    name: 'Token #1',
    media: { url: 'https://ipfs.io/ipfs/Qm/1', contentType },
    owner: 'SP000',
    ...overrides,
  };
}

describe('classifyNftMediaKind', () => {
  it('maps content-type families to renderer kinds', () => {
    expect(classifyNftMediaKind('image/png')).toBe('image');
    expect(classifyNftMediaKind('image/svg+xml')).toBe('image');
    expect(classifyNftMediaKind('video/mp4')).toBe('video');
    expect(classifyNftMediaKind('audio/mpeg')).toBe('audio');
    expect(classifyNftMediaKind('model/gltf-binary')).toBe('model');
    expect(classifyNftMediaKind('model/gltf+json')).toBe('model');
  });

  it('maps text, JSON, and HTML inscription content types', () => {
    expect(classifyNftMediaKind('text/plain')).toBe('text');
    expect(classifyNftMediaKind('text/plain; charset=utf-8')).toBe('text');
    expect(classifyNftMediaKind('text/markdown')).toBe('text');
    expect(classifyNftMediaKind('application/json')).toBe('text');
    expect(classifyNftMediaKind('application/json; charset=utf-8')).toBe('text');
    expect(classifyNftMediaKind('application/ld+json')).toBe('text');
    expect(classifyNftMediaKind('text/html')).toBe('html');
    expect(classifyNftMediaKind('text/html;charset=utf-8')).toBe('html');
    expect(classifyNftMediaKind('application/xhtml+xml')).toBe('html');
  });

  it('is unsupported for unknown or missing types', () => {
    expect(classifyNftMediaKind('application/octet-stream')).toBe('unsupported');
    expect(classifyNftMediaKind('application/pdf')).toBe('unsupported');
    expect(classifyNftMediaKind(undefined)).toBe('unsupported');
    expect(classifyNftMediaKind(null)).toBe('unsupported');
  });
});

describe('nftMediaPlayback', () => {
  it('autoplays muted, looped video thumbnails without controls', () => {
    expect(nftMediaPlayback('video', 'thumbnail')).toEqual({
      controls: false,
      autoPlay: true,
      loop: true,
      muted: true,
      playsInline: true,
    });
  });

  it('shows controls and does not autoplay in full mode', () => {
    expect(nftMediaPlayback('video', 'full')).toEqual({
      controls: true,
      autoPlay: false,
      loop: false,
      muted: false,
      playsInline: true,
    });
  });
});

describe('createNftCardView', () => {
  it('dispatches each media type to its renderer kind', () => {
    expect(createNftCardView(assetWith('image/png'), { hideBalance: false }).media.kind).toBe(
      'image'
    );
    expect(createNftCardView(assetWith('video/mp4'), { hideBalance: false }).media.kind).toBe(
      'video'
    );
    expect(createNftCardView(assetWith('audio/wav'), { hideBalance: false }).media.kind).toBe(
      'audio'
    );
    expect(createNftCardView(assetWith('model/gltf+json'), { hideBalance: false }).media.kind).toBe(
      'model'
    );
    expect(createNftCardView(assetWith('text/plain'), { hideBalance: false }).media.kind).toBe(
      'text'
    );
    expect(
      createNftCardView(assetWith('application/json'), { hideBalance: false }).media.kind
    ).toBe('text');
    expect(createNftCardView(assetWith('text/html'), { hideBalance: false }).media.kind).toBe(
      'html'
    );
  });

  it('builds a stable key and passes media URLs and preview metadata through', () => {
    const view = createNftCardView(
      assetWith('application/json', {
        media: {
          url: 'https://ord.example/content/1',
          contentType: 'application/json',
          previewUrl: '/api/ordinals/content/1',
          textPreview: '{"p":"brc-20"}',
        },
      }),
      { hideBalance: false }
    );
    expect(view.key).toBe('SP000.collection:1');
    expect(view.media.url).toBe('https://ord.example/content/1');
    expect(view.media.previewUrl).toBe('/api/ordinals/content/1');
    expect(view.media.textPreview).toBe('{"p":"brc-20"}');
  });

  it('formats a labelled floor estimate and masks it when balances are hidden', () => {
    const withFloor = assetWith('image/png', {
      collection: { name: 'Collection', floorPrice: { amount: '125.5', symbol: 'STX' } },
    });
    expect(createNftCardView(withFloor, { hideBalance: false }).floorText).toBe('125.5 STX');
    expect(createNftCardView(withFloor, { hideBalance: false }).floorLabel).toBe('Floor (est.)');
    expect(createNftCardView(withFloor, { hideBalance: true }).floorText).toBe('••••');
  });

  it('has no floor label when the collection has no floor', () => {
    const view = createNftCardView(assetWith('image/png'), { hideBalance: false });
    expect(view.floorText).toBeNull();
    expect(view.floorLabel).toBeNull();
  });

  it('surfaces rarity and collection metadata', () => {
    const view = createNftCardView(
      assetWith('image/png', {
        rarityRank: 42,
        collection: { name: 'The Explorer Guild', explorerUrl: 'https://explorer/x' },
      }),
      { hideBalance: false }
    );
    expect(view.rarityText).toBe('Rank #42');
    expect(view.collectionName).toBe('The Explorer Guild');
    expect(view.explorerUrl).toBe('https://explorer/x');
  });
});
