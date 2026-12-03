import { describe, expect, it } from 'vitest';
import { formatPValue, mannKendall, normalCdf } from '../stats';

describe('normalCdf', () => {
  it('is 0.5 at zero', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6);
  });

  it('matches known quantiles', () => {
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3);
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3);
    expect(normalCdf(2.576)).toBeCloseTo(0.995, 3);
  });

  it('is symmetric', () => {
    expect(normalCdf(1.3) + normalCdf(-1.3)).toBeCloseTo(1, 6);
  });
});

describe('mannKendall', () => {
  it('finds a strong increasing trend', () => {
    const result = mannKendall([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8]);
    expect(result).not.toBeNull();
    expect(result!.s).toBe(28); // every one of the 28 pairs increases
    expect(result!.z).toBeGreaterThan(0);
    expect(result!.p).toBeLessThan(0.05);
    expect(result!.significant).toBe(true);
  });

  it('finds a decreasing trend with a negative S', () => {
    const result = mannKendall([0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1]);
    expect(result!.s).toBe(-28);
    expect(result!.z).toBeLessThan(0);
    expect(result!.significant).toBe(true);
  });

  it('finds no trend in a flat series', () => {
    const result = mannKendall([0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(result!.s).toBe(0);
    expect(result!.p).toBe(1);
    expect(result!.significant).toBe(false);
  });

  it('does not call noise a trend', () => {
    const result = mannKendall([0.5, 0.52, 0.49, 0.51, 0.5, 0.48]);
    expect(result!.significant).toBe(false);
  });

  it('returns null below the minimum sample size', () => {
    expect(mannKendall([0.1, 0.2, 0.3])).toBeNull();
    expect(mannKendall([0.1, 0.2, 0.3], 3)).not.toBeNull();
  });

  it('ignores nulls, and counts only what is left', () => {
    const result = mannKendall([0.1, null, 0.2, undefined, 0.3, 0.4]);
    expect(result!.n).toBe(4);
  });

  it('is null when nulls leave too few points', () => {
    expect(mannKendall([0.1, null, null, null, 0.4])).toBeNull();
  });

  it('corrects the variance for ties', () => {
    const tied = mannKendall([0.5, 0.5, 0.5, 0.6, 0.7, 0.8])!;
    const untied = mannKendall([0.1, 0.2, 0.3, 0.6, 0.7, 0.8])!;
    // Ties carry less information, so the same direction is less significant.
    expect(tied.p).toBeGreaterThan(untied.p);
  });
});

describe('formatPValue', () => {
  it('floors very small values', () => {
    expect(formatPValue(0.00001)).toBe('< 0.001');
  });

  it('prints three decimals', () => {
    expect(formatPValue(0.0432)).toBe('0.043');
  });

  it('shows an em dash for a missing value', () => {
    expect(formatPValue(null)).toBe('—');
  });
});
