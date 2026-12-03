/**
 * Trend testing for the reports.
 *
 * Sen's slope (src/utils/sens.ts) says how fast; Mann-Kendall says whether the
 * monotonic trend is distinguishable from noise. Both are non-parametric,
 * which suits short, gappy, non-normal satellite series better than linear
 * regression with a t-test.
 */

export interface MannKendallResult {
  /** Kendall's S statistic: positive is an increasing trend. */
  s: number;
  /** Normal approximation of S, with a continuity correction. */
  z: number;
  /** Two-sided p-value. */
  p: number;
  /** Usable observations. */
  n: number;
  /** Conventional reading at alpha = 0.05; the report states alpha explicitly. */
  significant: boolean;
}

/**
 * Standard normal cumulative distribution, via an Abramowitz-Stegun erf
 * approximation. Accurate to ~1e-7, far beyond what a p-value needs here.
 */
export function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const z = Math.abs(x) / Math.SQRT2;

  const t = 1 / (1 + 0.3275911 * z);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-z * z);

  return 0.5 * (1 + sign * y);
}

/**
 * Mann-Kendall trend test with the tie correction.
 *
 * Returns null when fewer than `minN` usable observations remain: the normal
 * approximation is not trustworthy on a handful of points, and reporting a
 * p-value from three years would invite over-reading.
 */
export function mannKendall(
  values: Array<number | null | undefined>,
  minN = 4,
): MannKendallResult | null {
  const xs = values.filter(
    (v): v is number => v !== null && v !== undefined && !Number.isNaN(v),
  );
  const n = xs.length;
  if (n < minN) return null;

  let s = 0;
  for (let i = 0; i < n - 1; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      s += Math.sign(xs[j] - xs[i]);
    }
  }

  // Variance, reduced for groups of tied values.
  const counts = new Map<number, number>();
  for (const value of xs) counts.set(value, (counts.get(value) ?? 0) + 1);
  let tieTerm = 0;
  for (const t of counts.values()) {
    if (t > 1) tieTerm += t * (t - 1) * (2 * t + 5);
  }
  const variance = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;

  if (variance <= 0) {
    return { s, z: 0, p: 1, n, significant: false };
  }

  // Continuity correction: S is discrete, the normal approximation is not.
  const z = s > 0 ? (s - 1) / Math.sqrt(variance) : s < 0 ? (s + 1) / Math.sqrt(variance) : 0;
  const p = 2 * (1 - normalCdf(Math.abs(z)));

  return { s, z, p, n, significant: p < 0.05 };
}

/** Format a p-value for a table cell, with the usual "< 0.001" floor. */
export function formatPValue(p: number | null | undefined): string {
  if (p === null || p === undefined || Number.isNaN(p)) return '—';
  if (p < 0.001) return '< 0.001';
  return p.toFixed(3);
}
