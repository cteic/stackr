import { useEffect, useMemo, useRef, useState } from 'react';

import {
  computeDepthChartDomains,
  generateAskPath,
  generateBidPath,
  generateDepthLinePath,
  type DepthChartDomains,
} from '../core/depth-chart.js';
import { createLinearScale } from '../core/scales.js';
import type { ChartDimensions, DepthOrder } from '../core/types.js';
import { chartColors } from '../utils/color.js';
import { ChartContainer } from './chart-container.js';

export interface DepthChartProps {
  bids: DepthOrder[];
  asks: DepthOrder[];
  dimensions?: Partial<ChartDimensions>;
  bidColor?: string;
  askColor?: string;
  bidFillColor?: string;
  askFillColor?: string;
  className?: string;
}

const defaultMargin = { top: 16, right: 16, bottom: 32, left: 16 };

export function DepthChart({
  bids,
  asks,
  dimensions,
  bidColor = chartColors.bid,
  askColor = chartColors.ask,
  bidFillColor = chartColors.bidFill,
  askFillColor = chartColors.askFill,
  className,
}: DepthChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(dimensions?.width);
  const height = dimensions?.height ?? 300;
  const margin = { ...defaultMargin, ...dimensions?.margin };

  // Measure the real container width so the paths are computed at the same
  // width the SVG is rendered at — otherwise the chart squashes to one side.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (el.clientWidth > 0) setWidth(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 0) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // A live book changes its price range and total depth on every message.
  // Refitting the axes each time makes the whole chart jump, so the domains
  // are held until the data leaves them or shrinks well inside them.
  const [held, setHeld] = useState<DepthChartDomains | null>(null);
  const hasOrders = bids.length > 0 || asks.length > 0;
  const domains = computeDepthChartDomains(bids, asks, held);
  if (domains !== held) setHeld(domains);

  const { bidAreaPath, askAreaPath, bidLine, askLine, midPrice } = useMemo(() => {
    if (!hasOrders || !domains || width === undefined) {
      return { bidAreaPath: '', askAreaPath: '', bidLine: '', askLine: '', midPrice: 0 };
    }

    const priceDomain = domains.price;
    const amountDomain = domains.amount;

    const scaleX = createLinearScale({
      domain: priceDomain,
      range: [margin.left, width - margin.right],
    });
    const scaleY = createLinearScale({
      domain: amountDomain,
      range: [height - margin.bottom, margin.top],
    });

    const baseline = height - margin.bottom;

    const bestBid = bids.length > 0 ? Math.max(...bids.map((b) => b.price)) : 0;
    const bestAsk = asks.length > 0 ? Math.min(...asks.map((a) => a.price)) : 0;
    const mid = bestBid && bestAsk ? (bestBid + bestAsk) / 2 : bestBid || bestAsk;

    return {
      bidAreaPath: generateBidPath(bids, scaleX, scaleY, baseline),
      askAreaPath: generateAskPath(asks, scaleX, scaleY, baseline),
      bidLine: generateDepthLinePath(bids, scaleX, scaleY, false),
      askLine: generateDepthLinePath(asks, scaleX, scaleY, true),
      midPrice: scaleX(mid),
    };
  }, [bids, asks, hasOrders, domains, width, height, margin]);

  // No width is known until the container is measured. Drawing at a guessed
  // width first would make a narrow page scroll sideways for a moment, so the
  // chart holds its height and draws nothing until then.
  if (width === undefined) {
    return <div ref={containerRef} className={className} style={{ width: '100%', height }} />;
  }

  return (
    <div ref={containerRef} className={className} style={{ width: '100%' }}>
      <ChartContainer width={width} height={height} responsive={false}>
        {/* Grid line at midprice */}
        {midPrice > 0 && (
          <line
            x1={midPrice}
            x2={midPrice}
            y1={margin.top}
            y2={height - margin.bottom}
            stroke={chartColors.crosshair}
            strokeDasharray="4,4"
          />
        )}

        {/* Bid area + line */}
        {bidAreaPath && <path d={bidAreaPath} fill={bidFillColor} />}
        {bidLine && <path d={bidLine} fill="none" stroke={bidColor} strokeWidth={1.5} />}

        {/* Ask area + line */}
        {askAreaPath && <path d={askAreaPath} fill={askFillColor} />}
        {askLine && <path d={askLine} fill="none" stroke={askColor} strokeWidth={1.5} />}
      </ChartContainer>
    </div>
  );
}
