'use client';

import { formatTextPreview, isSameOriginPath, textPreviewBadge } from '@/lib/nft-text-preview';
import { useNftTextPreview } from '@/lib/nft-text-preview-query';
import type { NftCardMedia, NftMediaMode } from '@stackr/features';

interface TextPreviewPlaceholderProps {
  label: string;
  className: string;
}

function TextPreviewPlaceholder({ label, className }: TextPreviewPlaceholderProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-1 bg-muted text-muted-foreground ${className}`}
    >
      <span className="font-mono text-lg leading-none" aria-hidden>
        {'{ }'}
      </span>
      <span className="text-xs">{label}</span>
    </div>
  );
}

interface NftTextPreviewSurfaceProps {
  rawText: string;
  contentType: string | null;
  mode: NftMediaMode;
  alreadyTruncated?: boolean;
  className: string;
}

export function NftTextPreviewSurface({
  rawText,
  contentType,
  mode,
  alreadyTruncated = false,
  className,
}: NftTextPreviewSurfaceProps) {
  const formatted = formatTextPreview(rawText, contentType, mode, alreadyTruncated);
  const isFull = mode === 'full';
  const paddingClass = isFull ? 'p-4' : 'p-3';
  const preClass = isFull
    ? 'flex-1 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground'
    : 'flex-1 overflow-hidden whitespace-pre-wrap break-words font-mono text-[11px] leading-snug text-foreground';

  return (
    <div className={`flex flex-col bg-muted/80 text-left ${paddingClass} ${className}`}>
      <span className="mb-1.5 inline-block self-start rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {formatted.badge}
      </span>
      <pre className={preClass}>{formatted.text}</pre>
      {isFull && formatted.truncated && (
        <span className="mt-2 text-[11px] text-muted-foreground">Preview truncated</span>
      )}
    </div>
  );
}

interface RemoteNftTextPreviewProps {
  previewUrl: string;
  contentType: string | null;
  mode: NftMediaMode;
  className: string;
}

function RemoteNftTextPreview({
  previewUrl,
  contentType,
  mode,
  className,
}: RemoteNftTextPreviewProps) {
  const { data, isLoading } = useNftTextPreview(previewUrl);
  const badge = textPreviewBadge(contentType);

  if (isLoading) {
    return <TextPreviewPlaceholder label={`Loading ${badge}`} className={className} />;
  }
  if (!data || data.text.length === 0) {
    return <TextPreviewPlaceholder label={badge} className={className} />;
  }
  return (
    <NftTextPreviewSurface
      rawText={data.text}
      contentType={contentType}
      mode={mode}
      alreadyTruncated={data.truncated}
      className={className}
    />
  );
}

function resolveRemotePreviewPath(media: NftCardMedia): string | null {
  if (media.previewUrl !== null && isSameOriginPath(media.previewUrl)) {
    return media.previewUrl;
  }
  if (isSameOriginPath(media.url)) {
    return media.url;
  }
  return null;
}

export interface NftTextPreviewProps {
  media: NftCardMedia;
  mode: NftMediaMode;
  className: string;
}

export function NftTextPreview({ media, mode, className }: NftTextPreviewProps) {
  if (media.textPreview !== null) {
    return (
      <NftTextPreviewSurface
        rawText={media.textPreview}
        contentType={media.contentType}
        mode={mode}
        className={className}
      />
    );
  }

  const remotePath = resolveRemotePreviewPath(media);
  if (remotePath !== null) {
    return (
      <RemoteNftTextPreview
        previewUrl={remotePath}
        contentType={media.contentType}
        mode={mode}
        className={className}
      />
    );
  }

  return (
    <TextPreviewPlaceholder label={textPreviewBadge(media.contentType)} className={className} />
  );
}
