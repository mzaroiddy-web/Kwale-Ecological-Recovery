/**
 * Contrast helpers for the zone palette.
 *
 * Okabe-Ito yellow (#F0E442) is barely visible as a thin line on the paper
 * background, so light zone colours get a dark outline rather than being
 * swapped out: the palette has to stay colour-blind safe and consistent with
 * the printed figures.
 */

/** sRGB relative luminance, WCAG definition. 0 = black, 1 = white. */
export function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value.split('').map((c) => c + c).join('')
      : value.padEnd(6, '0').slice(0, 6);

  const channel = (pair: string) => {
    const srgb = parseInt(pair, 16) / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };

  const r = channel(full.slice(0, 2));
  const g = channel(full.slice(2, 4));
  const b = channel(full.slice(4, 6));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** True when a colour is too light to read against the paper background. */
export function needsDarkOutline(hex: string, threshold = 0.55): boolean {
  return relativeLuminance(hex) > threshold;
}

/** Outline colour for a swatch or line in this zone colour. */
export function outlineFor(hex: string): string {
  return needsDarkOutline(hex) ? '#1A1A1A' : 'rgba(0, 0, 0, 0.35)';
}
