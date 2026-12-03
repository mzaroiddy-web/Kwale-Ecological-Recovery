/**
 * Index colour ramp and value domains.
 * The backend must use these same values for the Earth Engine visualisation
 * so that the raster tiles and the legend agree.
 */

import type { IndexName } from '../services/IndexService';

/** Sequential ramp, bare soil (brown) to dense vegetation (green). */
export const INDEX_PALETTE: string[] = [
  '#8C510A',
  '#D8B365',
  '#F6E8C3',
  '#C7E9C0',
  '#74C476',
  '#238B45',
  '#00441B',
];

/** Display domain per index. Values outside are clamped. */
export const INDEX_DOMAIN: Record<IndexName, [number, number]> = {
  NDVI: [-0.1, 0.9],
  SAVI: [-0.1, 1.0],
};

/** Formulas, shown in the methods drawer. */
export const INDEX_FORMULA: Record<IndexName, string> = {
  NDVI: 'NDVI = (NIR − Red) / (NIR + Red)',
  SAVI: 'SAVI = 1.5 · (NIR − Red) / (NIR + Red + 0.5)',
};

/** CSS linear-gradient for the legend bar. */
export function paletteGradient(): string {
  const stops = INDEX_PALETTE.map(
    (c, i) => `${c} ${((i / (INDEX_PALETTE.length - 1)) * 100).toFixed(2)}%`,
  );
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/** Clamp a value into the index domain. */
export function clampToDomain(value: number, index: IndexName): number {
  const [min, max] = INDEX_DOMAIN[index];
  return Math.min(max, Math.max(min, value));
}

/** Colour for a value, by linear interpolation across the discrete ramp. */
export function colorForValue(value: number, index: IndexName): string {
  const [min, max] = INDEX_DOMAIN[index];
  const t = (clampToDomain(value, index) - min) / (max - min);
  const i = Math.min(
    INDEX_PALETTE.length - 1,
    Math.floor(t * (INDEX_PALETTE.length - 1) + 0.5),
  );
  return INDEX_PALETTE[i];
}

/** Five evenly spaced tick values across the domain. */
export function legendTicks(index: IndexName, count = 5): number[] {
  const [min, max] = INDEX_DOMAIN[index];
  return Array.from({ length: count }, (_, i) => min + ((max - min) * i) / (count - 1));
}
