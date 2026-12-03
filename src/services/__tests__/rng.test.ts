import { describe, expect, it } from 'vitest';
import { hashString, mulberry32, seededNoise, seededRng, seededUnit } from '../rng';

describe('seeded RNG', () => {
  it('hashes deterministically', () => {
    expect(hashString('central_dune')).toBe(hashString('central_dune'));
    expect(hashString('central_dune')).not.toBe(hashString('south_dune'));
  });

  it('produces the same sequence for the same seed', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('produces different sequences for different seeds', () => {
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });

  it('stays inside [0, 1)', () => {
    const r = seededRng('central_dune', 2019, 'NDVI');
    for (let i = 0; i < 500; i += 1) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('keys on all seed parts', () => {
    expect(seededUnit('central_dune', 2019)).toBe(seededUnit('central_dune', 2019));
    expect(seededUnit('central_dune', 2019)).not.toBe(seededUnit('central_dune', 2020));
  });

  it('keeps noise within [-1, 1]', () => {
    for (let year = 2000; year <= 2025; year += 1) {
      const n = seededNoise('central_dune', 'NDVI', year);
      expect(n).toBeGreaterThanOrEqual(-1);
      expect(n).toBeLessThanOrEqual(1);
    }
  });

  it('spreads values across the unit interval', () => {
    const values = Array.from({ length: 200 }, (_, i) => seededUnit('zone', i));
    const low = values.filter((v) => v < 0.5).length;
    expect(low).toBeGreaterThan(60);
    expect(low).toBeLessThan(140);
  });
});
