import { useQuery } from '@tanstack/react-query';

import { fetchTextPreview, isSameOriginPath } from './nft-text-preview';

const TEXT_PREVIEW_STALE_TIME = 10 * 60 * 1000;

export function useNftTextPreview(previewUrl: string | null) {
  return useQuery({
    queryKey: ['nft-text-preview', previewUrl],
    queryFn: () => fetchTextPreview(previewUrl ?? ''),
    enabled: previewUrl !== null && isSameOriginPath(previewUrl),
    staleTime: TEXT_PREVIEW_STALE_TIME,
    retry: false,
    refetchOnWindowFocus: false,
  });
}
