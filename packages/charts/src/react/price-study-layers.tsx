import { generateLinePath } from '../core/line.js';
import { closePath, lineTo } from '../core/paths.js';
import type { PriceStudies } from '../core/price-studies.js';
import { createLinearScale } from '../core/scales.js';
import type { DataPoint } from '../core/types.js';
import { chartColors } from '../utils/color.js';

export const studyColors = {
  bollinger: '#f5ac42',
  ema: '#2ac7b7',
  rsi: '#b88af2',
};

interface PriceStudyLayersProps {
  studies: PriceStudies;
  scaleX: (value: number) => number;
  scaleY: (value: number) => number;
}

export function PriceStudyLayers({ studies, scaleX, scaleY }: PriceStudyLayersProps) {
  const bands = studies.bollinger ?? [];
  const upper = generateLinePath(
    bands.map((point) => ({ x: point.x, y: point.upper })),
    scaleX,
    scaleY
  );
  const middle = generateLinePath(
    bands.map((point) => ({ x: point.x, y: point.middle })),
    scaleX,
    scaleY
  );
  const lower = generateLinePath(
    bands.map((point) => ({ x: point.x, y: point.lower })),
    scaleX,
    scaleY
  );
  const fill =
    bands.length >= 2
      ? upper +
        bands
          .slice()
          .reverse()
          .map((point) => lineTo(scaleX(point.x), scaleY(point.lower)))
          .join('') +
        closePath()
      : '';
  const ema =
    studies.ema && studies.ema.length >= 2 ? generateLinePath(studies.ema, scaleX, scaleY) : '';

  return (
    <>
      {fill && (
        <g role="img" aria-label="Bollinger Bands">
          <path d={fill} fill={studyColors.bollinger} fillOpacity={0.1} />
          <path d={upper} fill="none" stroke={studyColors.bollinger} />
          <path d={middle} fill="none" stroke={studyColors.bollinger} strokeDasharray="4 3" />
          <path d={lower} fill="none" stroke={studyColors.bollinger} />
        </g>
      )}
      {ema && (
        <path
          role="img"
          aria-label="EMA 20"
          d={ema}
          fill="none"
          stroke={studyColors.ema}
          strokeWidth={1.5}
        />
      )}
    </>
  );
}

export const RSI_PANE_HEIGHT = 105;

interface RsiPaneProps {
  data: DataPoint[];
  scaleX: (value: number) => number;
  left: number;
  right: number;
  top: number;
}

export function RsiPane({ data, scaleX, left, right, top }: RsiPaneProps) {
  const scaleY = createLinearScale({ domain: [0, 100], range: [top + 98, top + 20] });
  const path = generateLinePath(data, scaleX, scaleY);
  return (
    <g role="img" aria-label="RSI 14">
      <text x={left} y={top + 14} fill={studyColors.rsi} fontSize={11}>
        RSI 14
      </text>
      {[70, 30].map((level) => (
        <g key={level} transform={`translate(0, ${scaleY(level)})`}>
          <line x1={left} x2={right} stroke={chartColors.crosshair} strokeDasharray="4 4" />
          <text
            x={left - 10}
            textAnchor="end"
            dominantBaseline="central"
            fill={chartColors.text}
            fontSize={10}
          >
            {level}
          </text>
        </g>
      ))}
      <path d={path} fill="none" stroke={studyColors.rsi} strokeWidth={1.5} />
    </g>
  );
}
