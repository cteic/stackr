import { describe, expect, it, vi } from 'vitest';

import {
  fetchTextPreview,
  formatTextPreview,
  isJsonContentType,
  isSafeHttpsUrl,
  isSameOriginPath,
  MAX_CARD_PREVIEW_CHARS,
  MAX_TEXT_PREVIEW_BYTES,
  parseTextPreviewPayload,
  textPreviewBadge,
} from './nft-text-preview';

describe('isSafeHttpsUrl', () => {
  it('accepts https URLs and rejects unsafe schemes or malformed URLs', () => {
    expect(isSafeHttpsUrl('https://ord.example/content/1')).toBe(true);
    expect(isSafeHttpsUrl('http://ord.example/content/1')).toBe(false);
    expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpsUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpsUrl('not a url')).toBe(false);
  });
});

describe('isSameOriginPath', () => {
  it('accepts single-slash paths and rejects protocol-relative or external URLs', () => {
    expect(isSameOriginPath('/api/ordinals/content/abc')).toBe(true);
    expect(isSameOriginPath('//evil.example/x')).toBe(false);
    expect(isSameOriginPath('https://evil.example/x')).toBe(false);
  });

  it('rejects backslash paths that browsers treat as protocol-relative', () => {
    expect(isSameOriginPath('/\\evil.example/x')).toBe(false);
    expect(isSameOriginPath('/api\\..\\x')).toBe(false);
  });
});

describe('isJsonContentType and textPreviewBadge', () => {
  it('distinguishes JSON from plain text content types', () => {
    expect(isJsonContentType('application/json')).toBe(true);
    expect(isJsonContentType('application/json; charset=utf-8')).toBe(true);
    expect(isJsonContentType('application/ld+json')).toBe(true);
    expect(isJsonContentType('text/plain')).toBe(false);
    expect(isJsonContentType(null)).toBe(false);

    expect(textPreviewBadge('application/json')).toBe('JSON');
    expect(textPreviewBadge('text/plain')).toBe('TEXT');
    expect(textPreviewBadge(null)).toBe('TEXT');
  });
});

describe('formatTextPreview', () => {
  it('pretty-prints valid JSON inscriptions in full mode', () => {
    const result = formatTextPreview(
      '{"p":"brc-20","op":"mint","tick":"ordi"}',
      'application/json',
      'full'
    );
    expect(result).toEqual({
      badge: 'JSON',
      truncated: false,
      text: '{\n  "p": "brc-20",\n  "op": "mint",\n  "tick": "ordi"\n}',
    });
  });

  it('pretty-prints JSON stored under text/plain (common for BRC-20) and falls back when invalid', () => {
    const brc20 = formatTextPreview('{"p":"brc-20"}', 'text/plain', 'full');
    expect(brc20.text).toBe('{\n  "p": "brc-20"\n}');
    expect(brc20.badge).toBe('TEXT');

    const invalid = formatTextPreview('{not valid json}', 'application/json', 'full');
    expect(invalid.text).toBe('{not valid json}');
  });

  it('bounds thumbnail previews to MAX_CARD_PREVIEW_CHARS and full previews to MAX_TEXT_PREVIEW_BYTES', () => {
    const longLine = 'a'.repeat(MAX_CARD_PREVIEW_CHARS + 50);
    const thumb = formatTextPreview(longLine, 'text/plain', 'thumbnail');
    expect(thumb.truncated).toBe(true);
    expect(thumb.text.length).toBeLessThanOrEqual(MAX_CARD_PREVIEW_CHARS + 3);
    expect(thumb.text.endsWith('...')).toBe(true);

    const huge = 'b'.repeat(MAX_TEXT_PREVIEW_BYTES + 100);
    const full = formatTextPreview(huge, 'text/plain', 'full');
    expect(full.truncated).toBe(true);
    expect(full.text.length).toBe(MAX_TEXT_PREVIEW_BYTES + 3);
  });

  it('preserves server-reported truncation without attempting to parse partial JSON', () => {
    const result = formatTextPreview('{"p":"brc-20"', 'application/json', 'full', true);
    expect(result).toEqual({
      badge: 'JSON',
      truncated: true,
      text: '{"p":"brc-20"',
    });
  });
});

describe('parseTextPreviewPayload', () => {
  it('accepts valid payloads and rejects non-objects or missing text', () => {
    expect(parseTextPreviewPayload({ text: 'hello', truncated: true })).toEqual({
      text: 'hello',
      truncated: true,
    });
    expect(parseTextPreviewPayload({ text: 'hello' })).toEqual({
      text: 'hello',
      truncated: false,
    });
    expect(parseTextPreviewPayload(null)).toBeNull();
    expect(parseTextPreviewPayload('raw')).toBeNull();
    expect(parseTextPreviewPayload({ truncated: false })).toBeNull();
  });
});

describe('fetchTextPreview', () => {
  it('refuses non-same-origin paths before calling fetch', async () => {
    const fetchImpl = vi.fn();
    await expect(fetchTextPreview('https://evil.example/a', fetchImpl)).rejects.toThrow(
      /same-origin/
    );
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('parses JSON proxy responses and falls back to bounded plain text', async () => {
    const jsonFetch = vi.fn(async () => Response.json({ text: 'hello world', truncated: false }));
    await expect(fetchTextPreview('/api/ordinals/content/1', jsonFetch)).resolves.toEqual({
      text: 'hello world',
      truncated: false,
    });

    const textFetch = vi.fn(
      async () =>
        new Response('z'.repeat(MAX_TEXT_PREVIEW_BYTES + 10), {
          headers: { 'content-type': 'text/plain' },
        })
    );
    const bounded = await fetchTextPreview('/api/ordinals/content/2', textFetch);
    expect(bounded.truncated).toBe(true);
    expect(bounded.text.length).toBe(MAX_TEXT_PREVIEW_BYTES);

    const shortTextFetch = vi.fn(
      async () => new Response('plain note', { headers: { 'content-type': 'text/plain' } })
    );
    await expect(fetchTextPreview('/api/ordinals/content/3', shortTextFetch)).resolves.toEqual({
      text: 'plain note',
      truncated: false,
    });

    const jsonWithoutText = vi.fn(async () => Response.json({ p: 'brc-20' }));
    await expect(fetchTextPreview('/api/ordinals/content/5', jsonWithoutText)).resolves.toEqual({
      text: '{"p":"brc-20"}',
      truncated: false,
    });

    const failingFetch = vi.fn(async () => new Response('fail', { status: 502 }));
    await expect(fetchTextPreview('/api/ordinals/content/4', failingFetch)).rejects.toThrow(/502/);
  });
});
