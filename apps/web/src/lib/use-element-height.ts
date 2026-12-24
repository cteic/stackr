import { useEffect, useState } from 'react';

/**
 * The content height of `element` in whole pixels, kept current as it
 * resizes. Undefined until the first measurement, or with no element.
 */
export function useElementHeight(element: HTMLElement | null): number | undefined {
  const [height, setHeight] = useState<number>();

  useEffect(() => {
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) setHeight(Math.floor(entry.contentRect.height));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);

  return height;
}
