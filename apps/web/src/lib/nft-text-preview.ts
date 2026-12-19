import type { NftMediaMode } from '@stackr/features';

export const MAX_TEXT_PREVIEW_BYTES = 4096;
export const MAX_CARD_PREVIEW_CHARS = 240;

export interface TextPreviewPayload {
  text: string;
  truncated: boolean;
}

export interface FormattedTextPreview {
  text: string;
  truncated: boolean;
  badge: string;
}

export function isSafeHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSameOriginPath(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//') && !url.includes('\\');
}

export function isJsonContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const bare = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return bare === 'application/json' || bare.endsWith('+json');
}

export function textPreviewBadge(contentType: string | null): string {
  return isJsonContentType(contentType) ? 'JSON' : 'TEXT';
}

function maybeFormatJson(
  raw: string,
  contentType: string | null,
  alreadyTruncated: boolean
): string {
  if (alreadyTruncated) return raw;
  const trimmed = raw.trim();
  const looksJson =
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'));
  if (!isJsonContentType(contentType) && !looksJson) {
    return raw;
  }
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return raw;
  }
}

export function formatTextPreview(
  raw: string,
  contentType: string | null,
  mode: NftMediaMode,
  alreadyTruncated = false
): FormattedTextPreview {
  const badge = textPreviewBadge(contentType);
  const formatted = maybeFormatJson(raw, contentType, alreadyTruncated);
  const limit = mode === 'thumbnail' ? MAX_CARD_PREVIEW_CHARS : MAX_TEXT_PREVIEW_BYTES;
  if (formatted.length > limit) {
    return {
      text: `${formatted.slice(0, limit).trimEnd()}...`,
      truncated: true,
      badge,
    };
  }
  return {
    text: formatted,
    truncated: alreadyTruncated,
    badge,
  };
}

export function parseTextPreviewPayload(raw: unknown): TextPreviewPayload | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if (!('text' in raw) || typeof raw.text !== 'string') return null;
  const truncated = 'truncated' in raw && raw.truncated === true;
  return { text: raw.text, truncated };
}

function parseJsonOrNull(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function fetchTextPreview(
  previewUrl: string,
  fetchImpl: typeof fetch = fetch
): Promise<TextPreviewPayload> {
  if (!isSameOriginPath(previewUrl)) {
    throw new Error('Preview URL must be a same-origin path');
  }
  const res = await fetchImpl(previewUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch text preview: ${res.status}`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  const rawText = await res.text();
  if (contentType.toLowerCase().includes('application/json')) {
    const parsed = parseTextPreviewPayload(parseJsonOrNull(rawText));
    if (parsed !== null) {
      return parsed;
    }
  }
  if (rawText.length > MAX_TEXT_PREVIEW_BYTES) {
    return { text: rawText.slice(0, MAX_TEXT_PREVIEW_BYTES), truncated: true };
  }
  return { text: rawText, truncated: false };
}
