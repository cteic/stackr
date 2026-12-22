'use client';

import { useEffect, useRef } from 'react';

interface Drop {
  x: number;
  y: number;
  depth: number;
}

/**
 * The landing's rain. This component is the only owner of the effect: it
 * runs one animation frame loop, stops it while paused, offscreen, in a
 * hidden tab or under reduced motion, and releases everything on unmount.
 */
export function RainCanvas({ paused }: { paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let last = 0;
    let width = 0;
    let height = 0;
    let visible = true;
    let drops: Drop[] = [];

    function resize() {
      if (!canvas || !context) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      drops = Array.from({ length: Math.min(186, Math.floor(width * 0.14)) }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        depth: Math.random(),
      }));
    }

    function draw(time: number) {
      frame = requestAnimationFrame(draw);
      if (!context || time - last < 31) return;
      const elapsed = Math.min(60, time - last);
      last = time;
      context.clearRect(0, 0, width, height);
      for (const drop of drops) {
        const length = 6 + 15 * drop.depth;
        const fall = elapsed * (0.31 + drop.depth * 0.48);
        drop.y += fall;
        drop.x -= fall * 0.18;
        if (drop.y > height + length) {
          drop.y = -15;
          drop.x = Math.random() * width;
        }
        if (drop.x < 0) drop.x += width;
        context.strokeStyle = `rgba(151,222,255,${0.055 + 0.25 * drop.depth * drop.depth})`;
        context.lineWidth = 0.55 + 0.65 * drop.depth;
        context.beginPath();
        context.moveTo(drop.x, drop.y);
        context.lineTo(drop.x + length * 0.18, drop.y - length);
        context.stroke();
      }
    }

    function sync() {
      cancelAnimationFrame(frame);
      context?.clearRect(0, 0, width, height);
      if (!paused && visible && !document.hidden && !reduced.matches) {
        frame = requestAnimationFrame(draw);
      }
    }

    resize();
    const resizeObserver = new ResizeObserver(() => {
      resize();
      sync();
    });
    resizeObserver.observe(canvas);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false;
      sync();
    });
    intersection.observe(canvas);
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', sync);
    sync();

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
    };
  }, [paused]);

  return (
    <canvas ref={ref} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" />
  );
}
