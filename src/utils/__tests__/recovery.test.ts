import { describe, expect, it } from 'vitest';
import { recoveryRatio } from '../recovery';

describe('recoveryRatio', () => {
  it('divides the zone mean by the mean of the reference means', () => {
    expect(recoveryRatio(0.4, [0.7, 0.9])).toBeCloseTo(0.5, 10);
  });

  it('returns 1 when the zone sits at the reference level', () => {
    expect(recoveryRatio(0.8, [0.8, 0.8])).toBe(1);
  });

  it('can exceed 1 when the zone is greener than the references', () => {
    expect(recoveryRatio(0.9, [0.6])).toBeCloseTo(1.5, 10);
  });

  it('ignores null and undefined reference means', () => {
    expect(recoveryRatio(0.35, [0.7, null, undefined])).toBeCloseTo(0.5, 10);
  });

  it('is null when the zone has no mean', () => {
    expect(recoveryRatio(null, [0.7])).toBeNull();
    expect(recoveryRatio(undefined, [0.7])).toBeNull();
    expect(recoveryRatio(Number.NaN, [0.7])).toBeNull();
  });

  it('is null when no reference mean is available', () => {
    expect(recoveryRatio(0.4, [])).toBeNull();
    expect(recoveryRatio(0.4, [null, undefined])).toBeNull();
  });

  it('is null when the reference average is not positive', () => {
    expect(recoveryRatio(0.4, [0])).toBeNull();
    expect(recoveryRatio(0.4, [-0.2, 0.1])).toBeNull();
  });

  it('handles a zero zone mean without returning null', () => {
    expect(recoveryRatio(0, [0.7])).toBe(0);
  });
});
