/**
 * Sen's slope estimator (Theil-Sen): the median of the pairwise slopes
 * (y_j - y_i) / (x_j - x_i) over all i < j.
 *
 * It is the usual non-parametric trend estimate for short, noisy environmental
 * series: robust to outliers, makes no normality assumption, and reports change
 * per year directly. Pairs where either value is null, or where the two years
 * are equal, are dropped. At least two usable points are needed.
 */

export function sensSlope(
  years: Array<number | null | undefined>,
  values: Array<number | null | undefined>,
): number | null {
  const n = Math.min(years.length, values.length);
  const xs: number[] = [];
  const ys: number[] = [];

  for (let i = 0; i < n; i += 1) {
    const x = years[i];
    const y = values[i];
    if (x === null || x === undefined || !Number.isFinite(x)) continue;
    if (y === null || y === undefined || !Number.isFinite(y)) continue;
    xs.push(x);
    ys.push(y);
  }

  if (xs.length < 2) return null;

  const slopes: number[] = [];
  for (let i = 0; i < xs.length - 1; i += 1) {
    for (let j = i + 1; j < xs.length; j += 1) {
      const dx = xs[j] - xs[i];
      if (dx === 0) continue;
      slopes.push((ys[j] - ys[i]) / dx);
    }
  }

  if (slopes.length === 0) return null;
  return median(slopes);
}

export function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}
