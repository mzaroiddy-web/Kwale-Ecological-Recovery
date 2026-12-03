/**
 * Number formatting. One place, so every figure, table and card agrees.
 *
 * House rules:
 *  - index values to 3 decimals;
 *  - areas to 1 decimal, with "ha";
 *  - percentages to 1 decimal, with "%";
 *  - a missing value is an em dash, never 0.
 */

export const MISSING = '—';

function isMissing(value: number | null | undefined): boolean {
  return value === null || value === undefined || Number.isNaN(value);
}

/** Fixed-decimal formatter that never prints "-0.000". */
function fixed(value: number, decimals: number): string {
  const out = value.toFixed(decimals);
  return out === `-${(0).toFixed(decimals)}` ? (0).toFixed(decimals) : out;
}

/** Index value, 3 decimals: 0.412 */
export function formatIndex(value: number | null | undefined): string {
  return isMissing(value) ? MISSING : fixed(value as number, 3);
}

/** Index value with its standard deviation: 0.412 ± 0.087 */
export function formatMeanSd(
  mean: number | null | undefined,
  sd: number | null | undefined,
): string {
  if (isMissing(mean)) return MISSING;
  if (isMissing(sd)) return formatIndex(mean);
  return `${formatIndex(mean)} ± ${formatIndex(sd)}`;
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

/** Sen's slope, 4 decimals with its unit: +0.0123 yr⁻¹ */
export function formatSlope(value: number | null | undefined): string {
  if (isMissing(value)) return MISSING;
  const v = value as number;
  const sign = v > 0 ? '+' : '';
  return `${sign}${fixed(v, 4)} yr⁻¹`;
}

/** Whole count with thousands separators: 1 684 */
export function formatCount(value: number | null | undefined): string {
  if (isMissing(value)) return MISSING;
  return Math.round(value as number)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Year, or an em dash when there is none. */
export function formatYear(year: number | null | undefined): string {
  return isMissing(year) ? MISSING : String(Math.round(year as number));
}
