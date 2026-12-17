/**
 * WCAG 2.x contrast for the wallet's colour syntax: `#rrggbb` and `rgba()`.
 * A translucent colour is flattened over the colour it sits on before it is
 * measured, which is how the screen draws it.
 */

type Rgba = readonly [red: number, green: number, blue: number, alpha: number];

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const RGBA = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i;

export function parseColor(color: string): Rgba {
  const hex = HEX.exec(color);
  if (hex) {
    return [parseInt(hex[1] ?? '', 16), parseInt(hex[2] ?? '', 16), parseInt(hex[3] ?? '', 16), 1];
  }
  const rgba = RGBA.exec(color);
  if (rgba) {
    return [Number(rgba[1]), Number(rgba[2]), Number(rgba[3]), Number(rgba[4] ?? 1)];
  }
  throw new Error(`Expected #rrggbb or rgba(), got "${color}"`);
}

function toHex(channel: number): string {
  return Math.round(channel).toString(16).padStart(2, '0');
}

/** The opaque `#rrggbb` the screen shows when `color` is drawn over `backdrop`. */
export function flatten(color: string, backdrop: string): string {
  const [red, green, blue, alpha] = parseColor(color);
  const [backRed, backGreen, backBlue, backAlpha] = parseColor(backdrop);
  if (backAlpha !== 1) {
    throw new Error(`Backdrop must be opaque, got "${backdrop}"`);
  }
  const mix = (top: number, bottom: number): number => top * alpha + bottom * (1 - alpha);
  return `#${toHex(mix(red, backRed))}${toHex(mix(green, backGreen))}${toHex(mix(blue, backBlue))}`;
}

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(color: string): number {
  const [red, green, blue] = parseColor(color);
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

/** Contrast of `foreground` drawn on the opaque `background`, from 1 to 21. */
export function contrastRatio(foreground: string, background: string): number {
  const first = luminance(flatten(foreground, background));
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
