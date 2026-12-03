import { describe, expect, it } from 'vitest';
import { median, sensSlope } from '../sens';

describe('sensSlope', () => {
  it('recovers the slope of a perfectly linear series', () => {
    const years = [2015, 2016, 2017, 2018];
    const values = [0.2, 0.3, 0.4, 0.5];
    expect(sensSlope(years, values)).toBeCloseTo(0.1, 10);
  });

  it('is negative for a declining series', () => {
    expect(sensSlope([2000, 2001, 2002], [0.6, 0.5, 0.4])).toBeCloseTo(-0.1, 10);
  });

  it('is zero for a flat series', () => {
    expect(sensSlope([2000, 2001, 2002], [0.5, 0.5, 0.5])).toBe(0);
  });

  it('ignores null and undefined values', () => {
    const slope = sensSlope([2015, 2016, 2017, 2018], [0.2, null, undefined, 0.5]);
    expect(slope).toBeCloseTo(0.1, 10);
  });

  it('resists a single wild outlier better than least squares', () => {
    const years = [2015, 2016, 2017, 2018, 2019];
    const values = [0.2, 0.3, 0.4, 0.5, 9];
    // Median of pairwise slopes stays near the true 0.1 trend.
    expect(sensSlope(years, values)).toBeCloseTo(0.1, 10);
  });

  it('needs at least two usable points', () => {
    expect(sensSlope([2015], [0.2])).toBeNull();
    expect(sensSlope([2015, 2016], [0.2, null])).toBeNull();
    expect(sensSlope([], [])).toBeNull();
  });

  it('drops pairs that share a year', () => {
    expect(sensSlope([2015, 2015], [0.2, 0.4])).toBeNull();
  });

  it('handles unordered input', () => {
    expect(sensSlope([2018, 2015, 2016], [0.5, 0.2, 0.3])).toBeCloseTo(0.1, 10);
  });
});

describe('median', () => {
  it('takes the middle of an odd-length set', () => {
    expect(median([3, 1, 2])).toBe(2);
  });

  it('averages the middle pair of an even-length set', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});
