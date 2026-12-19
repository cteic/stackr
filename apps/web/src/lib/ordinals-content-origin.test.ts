import { describe, expect, it } from 'vitest';

import {
  DEFAULT_ORDINALS_CONTENT_ORIGIN,
  inscriptionContentUrl,
  ordinalsFrameOrigins,
  parseOrdinalsContentOrigin,
} from './ordinals-content-origin';

describe('parseOrdinalsContentOrigin', () => {
  it('keeps only the origin of an https URL', () => {
    expect(parseOrdinalsContentOrigin(' https://media.example.com/path/ ')).toBe(
      'https://media.example.com'
    );
  });

  it.each([undefined, '', 'http://10.0.0.5:8080', 'javascript:alert(1)', 'not a url'])(
    'rejects %j',
    (raw) => {
      expect(parseOrdinalsContentOrigin(raw)).toBeUndefined();
    }
  );
});

describe('ordinalsFrameOrigins', () => {
  it('always allows the default origin and adds a configured one', () => {
    expect(ordinalsFrameOrigins(undefined)).toEqual([DEFAULT_ORDINALS_CONTENT_ORIGIN]);
    expect(ordinalsFrameOrigins('https://media.example.com')).toEqual([
      DEFAULT_ORDINALS_CONTENT_ORIGIN,
      'https://media.example.com',
    ]);
    expect(ordinalsFrameOrigins('http://internal:8080')).toEqual([DEFAULT_ORDINALS_CONTENT_ORIGIN]);
  });
});

describe('inscriptionContentUrl', () => {
  it('builds a public content link, or none without an origin', () => {
    expect(inscriptionContentUrl('https://ordinals.com', 'abci0')).toBe(
      'https://ordinals.com/content/abci0'
    );
    expect(inscriptionContentUrl(undefined, 'abci0')).toBeUndefined();
  });
});
