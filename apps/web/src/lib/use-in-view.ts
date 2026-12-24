import { useEffect, useState } from 'react';

/**
 * True once `element` has come within `margin` of the viewport, and true from
 * then on. Without IntersectionObserver it is true at once.
 */
export function useInView(element: HTMLElement | null, margin = '200px'): boolean {
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    if (!element || seen) return;
    if (typeof IntersectionObserver !== 'function') {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { rootMargin: margin }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, margin, seen]);

  return seen;
}
