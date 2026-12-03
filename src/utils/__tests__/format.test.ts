import { describe, expect, it } from 'vitest';
import {
  MISSING,
  formatArea,
  formatCount,
  formatFraction,
  formatIndex,
  formatMeanSd,
  formatPercent,
  formatRatio,
  formatSlope,
  formatYear,
  validFraction,
} from '../format';

describe('formatIndex', () => {
  it('uses three decimals', () => {
    expect(formatIndex(0.4)).toBe('0.400');
    expect(formatIndex(0.41249)).toBe('0.412');
    expect(formatIndex(-0.0732)).toBe('-0.073');
  });

  it('shows an em dash for missing values, never 0', () => {
    expect(formatIndex(null)).toBe(MISSING);
    expect(formatIndex(undefined)).toBe(MISSING);
    expect(formatIndex(Number.NaN)).toBe(MISSING);
    expect(formatIndex(0)).toBe('0.000');
  });

  it('never prints negative zero', () => {
    expect(formatIndex(-0.0001)).toBe('0.000');
  });
});

describe('formatMeanSd', () => {
  it('joins mean and sd with a plus-minus sign', () => {
    expect(formatMeanSd(0.412, 0.087)).toBe('0.412 ± 0.087');
  });

  it('drops the sd when it is missing', () => {
    expect(formatMeanSd(0.412, null)).toBe('0.412');
  });

  it('is an em dash when the mean is missing', () => {
    expect(formatMeanSd(null, 0.087)).toBe(MISSING);
  });
});

describe('unit formatters', () => {
  it('formats areas with ha and one decimal', () => {
    expect(formatArea(171.94)).toBe('171.9 ha');
    expect(formatArea(null)).toBe(MISSING);
  });

  it('formats percentages with a unit', () => {
    expect(formatPercent(88.24)).toBe('88.2 %');
    expect(formatPercent(null)).toBe(MISSING);
  });

  it('converts fractions to percentages', () => {
    expect(formatFraction(0.8824)).toBe('88.2 %');
    expect(formatFraction(null)).toBe(MISSING);
  });

  it('formats ratios to two decimals without a unit', () => {
    expect(formatRatio(0.6666)).toBe('0.67');
    expect(formatRatio(null)).toBe(MISSING);
  });

  it('formats slopes with a sign and per-year unit', () => {
    expect(formatSlope(0.0123)).toBe('+0.0123 yr⁻¹');
    expect(formatSlope(-0.0123)).toBe('-0.0123 yr⁻¹');
    expect(formatSlope(null)).toBe(MISSING);
  });

  it('groups large counts with a thin space', () => {
    expect(formatCount(1684)).toBe('1 684');
    expect(formatCount(912)).toBe('912');
    expect(formatCount(1234567)).toBe('1 234 567');
    expect(formatCount(null)).toBe(MISSING);
  });

  it('formats years as integers', () => {
    expect(formatYear(2019)).toBe('2019');
    expect(formatYear(null)).toBe(MISSING);
  });
});

describe('validFraction', () => {
  it('divides valid by total pixels', () => {
    expect(validFraction(1684, 1910)).toBeCloseTo(0.8817, 4);
  });

  it('is zero, not null, when nothing is valid', () => {
    expect(validFraction(0, 1910)).toBe(0);
  });

  it('is null when the total is missing or zero', () => {
    expect(validFraction(1684, 0)).toBeNull();
    expect(validFraction(1684, null)).toBeNull();
    expect(validFraction(null, 1910)).toBeNull();
  });
});
