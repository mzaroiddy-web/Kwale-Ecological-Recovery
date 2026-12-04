/**
 * Number formatting. One place, so every figure, table and card agrees.
 *
 * House rules:
 *  - NDVI/SAVI to 3 decimals; LST to 2 decimals with "°C"; CHIRPS to 1 decimal with "%";
 *  - areas to 1 decimal, with "ha";
 *  - percentages to 1 decimal, with "%";
 *  - a missing value is an em dash, never 0.
 */

import type { IndexName } from '../services/IndexService';

export const MISSING = '—';

function isMissing(value: number | null | undefined): boolean {
  return value === null || value === undefined || !Number.isFinite(value);
}

/** Fixed-decimal formatter that never prints "-0.000". */
function fixed(value: number, decimals: number): string {
  const out = value.toFixed(decimals);
  return out === `-${(0).toFixed(decimals)}` ? (0).toFixed(decimals) : out;
}

function indexSpec(index?: IndexName): { decimals: number; unit: string; slopeDecimals: number } {
  if (index === 'LST') return { decimals: 2, unit: ' °C', slopeDecimals: 2 };
  if (index === 'CHIRPS') return { decimals: 1, unit: ' %', slopeDecimals: 2 };
  return { decimals: 3, unit: '', slopeDecimals: 4 };
}

/** Index value: 0.412 (NDVI/SAVI), 31.49 °C (LST), or -12.3 % (CHIRPS). */
export function formatIndex(value: number | null | undefined, index?: IndexName): string {
  if (isMissing(value)) return MISSING;
  const { decimals, unit } = indexSpec(index);
  return `${fixed(value as number, decimals)}${unit}`;
}

/** Index value with its standard deviation: 0.412 ± 0.087 or 31.49 ± 1.24 °C. */
export function formatMeanSd(
  mean: number | null | undefined,
  sd: number | null | undefined,
  index?: IndexName,
): string {
  if (isMissing(mean)) return MISSING;
  if (isMissing(sd)) return formatIndex(mean, index);
  const { decimals, unit } = indexSpec(index);
  return `${fixed(mean as number, decimals)} ± ${fixed(sd as number, decimals)}${unit}`;
}

/** Area with unit, 1 decimal: 171.9 ha */
export function formatArea(areaHa: number | null | undefined): string {
  return isMissing(areaHa) ? MISSING : `${fixed(areaHa as number, 1)} ha`;
}

/** Percentage with unit, 1 decimal: 88.2 % */
export function formatPercent(value: number | null | undefined): string {
  return isMissing(value) ? MISSING : `${fixed(value as number, 1)} %`;
}

/** A 0-1 fraction rendered as a percentage: 0.882 -> 88.2 % */
export function formatFraction(fraction: number | null | undefined): string {
  return isMissing(fraction) ? MISSING : formatPercent((fraction as number) * 100);
}

/** Valid-pixel share from the two counts. */
export function validFraction(
  validPixels: number | null | undefined,
  totalPixels: number | null | undefined,
): number | null {
  if (isMissing(validPixels) || isMissing(totalPixels) || (totalPixels as number) <= 0) return null;
  return (validPixels as number) / (totalPixels as number);
}

/** Recovery ratio, 2 decimals (a ratio, so no unit). */
export function formatRatio(value: number | null | undefined): string {
  return isMissing(value) ? MISSING : fixed(value as number, 2);
}

/** Sen's slope with its unit: +0.0123 yr⁻¹ (or -0.18 °C yr⁻¹ for LST). */
export function formatSlope(value: number | null | undefined, index?: IndexName): string {
  if (isMissing(value)) return MISSING;
  const { slopeDecimals, unit } = indexSpec(index);
  const formatted = fixed(value as number, slopeDecimals);
  const sign = Number(formatted) > 0 ? '+' : '';
  return `${sign}${formatted}${unit} yr⁻¹`;
}

/** Whole count with thin-space thousands separators: 1 684 */
export function formatCount(value: number | null | undefined): string {
  if (isMissing(value)) return MISSING;
  return Math.round(value as number)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
}

/** Year, or an em dash when there is none. */
export function formatYear(year: number | null | undefined): string {
  return isMissing(year) ? MISSING : String(Math.round(year as number));
}
