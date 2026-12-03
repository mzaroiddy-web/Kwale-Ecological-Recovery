import { describe, expect, it } from 'vitest';
import {
  chooseScaleBar,
  fitAspect,
  formatDegreesMinutes,
  graticuleTicks,
  groundMetresPerPixel,
  groundWidthMetres,
  padBounds,
  unionBounds,
  type LngLatBounds,
} from '../cartography';

// The real study area, from public/data/study_area.geojson.
const STUDY: LngLatBounds = {
  west: 39.379846,
  south: -4.495811,
  east: 39.513916,
  north: -4.313673,
};

describe('extent fitting', () => {
  it('unions several zone extents', () => {
    const a = { west: 39.4, south: -4.4, east: 39.42, north: -4.38 };
    const b = { west: 39.44, south: -4.45, east: 39.46, north: -4.43 };
    expect(unionBounds([a, b])).toEqual({
      west: 39.4,
      south: -4.45,
      east: 39.46,
      north: -4.38,
    });
  });

  it('is null with nothing to union', () => {
    expect(unionBounds([])).toBeNull();
  });

  it('adds a 10 per cent margin on every side', () => {
    const padded = padBounds({ west: 0, south: 0, east: 10, north: 20 }, 0.1);
    expect(padded).toEqual({ west: -1, east: 11, south: -2, north: 22 });
  });

  it('still pads a zero-size extent', () => {
    const padded = padBounds({ west: 39.4, south: -4.4, east: 39.4, north: -4.4 }, 0.1);
    expect(padded.east).toBeGreaterThan(padded.west);
    expect(padded.north).toBeGreaterThan(padded.south);
  });

  it('widens a tall extent to the target aspect', () => {
    const fitted = fitAspect({ west: 39.4, south: -4.5, east: 39.42, north: -4.3 }, 1.5);
    expect(fitted.east - fitted.west).toBeGreaterThan(0.02);
    expect(fitted.north).toBeCloseTo(-4.3, 6);
  });

  it('heightens a wide extent to the target aspect', () => {
    const fitted = fitAspect({ west: 39.0, south: -4.45, east: 39.5, north: -4.4 }, 1.5);
    expect(fitted.north - fitted.south).toBeGreaterThan(0.05);
    expect(fitted.west).toBeCloseTo(39.0, 6);
  });

  it('leaves an extent that already matches', () => {
    const square = fitAspect(STUDY, 1);
    expect(fitAspect(square, 1)).toEqual(square);
  });
});

describe('ground distance', () => {
  // Independent check: 0.134072 degrees of longitude at 4.4 S is
  // 0.134072 * 111320 m * cos(4.4) = about 14,874 m.
  it('matches a hand-computed width for the study area', () => {
    const km = groundWidthMetres(STUDY) / 1000;
    expect(km).toBeGreaterThan(14.5);
    expect(km).toBeLessThan(15.3);
  });

  it('applies the latitude correction', () => {
    const atEquator = groundWidthMetres({ west: 0, east: 1, south: -0.01, north: 0.01 });
    const atSixty = groundWidthMetres({ west: 0, east: 1, south: 59.99, north: 60.01 });
    // cos(60) = 0.5, so a degree of longitude is half as long on the ground.
    expect(atSixty / atEquator).toBeCloseTo(0.5, 2);
  });

  it('scales metres per pixel with the canvas width', () => {
    expect(groundMetresPerPixel(STUDY, 1000)).toBeCloseTo(
      groundMetresPerPixel(STUDY, 500) / 2,
      6,
    );
  });
});

describe('scale bar', () => {
  it('picks a round length near a fifth of the width', () => {
    const bar = chooseScaleBar(STUDY, 900);
    expect([500, 1000, 2000, 5000]).toContain(bar.metres);
    // About 14.9 km across 900 px: a fifth is about 3.3 km.
    expect(bar.metres).toBeGreaterThanOrEqual(2000);
  });

  it('is measurably correct: bar pixels match its ground length', () => {
    const width = 900;
    const bar = chooseScaleBar(STUDY, width);
    const metresPerPixel = groundMetresPerPixel(STUDY, width);
    expect(bar.pixels * metresPerPixel).toBeCloseTo(bar.metres, 6);
  });

  it('spans a plausible share of the map width', () => {
    const bar = chooseScaleBar(STUDY, 900);
    expect(bar.pixels / 900).toBeGreaterThan(0.1);
    expect(bar.pixels / 900).toBeLessThan(0.45);
  });

  it('labels kilometres above 1 km and metres below', () => {
    expect(chooseScaleBar(STUDY, 900).label).toMatch(/km$/);
    const tiny = chooseScaleBar({ west: 39.4, east: 39.41, south: -4.4, north: -4.39 }, 900);
    expect(tiny.label).toBe('500 m');
  });

  it('uses alternating segments', () => {
    expect(chooseScaleBar(STUDY, 900).segments).toBe(4);
  });
});

describe('degree and minute labels', () => {
  it('formats southern latitudes', () => {
    expect(formatDegreesMinutes(-4.4, 'lat')).toBe('4°24′S');
  });

  it('formats eastern longitudes', () => {
    expect(formatDegreesMinutes(39.45, 'lng')).toBe('39°27′E');
  });

  it('pads single-digit minutes', () => {
    expect(formatDegreesMinutes(39.05, 'lng')).toBe('39°03′E');
  });

  it('carries 60 minutes into the next degree', () => {
    expect(formatDegreesMinutes(4.9999, 'lat')).toBe('5°00′N');
  });

  it('handles the other hemispheres', () => {
    expect(formatDegreesMinutes(4.5, 'lat')).toBe('4°30′N');
    expect(formatDegreesMinutes(-39.5, 'lng')).toBe('39°30′W');
  });
});

describe('graticule ticks', () => {
  it('returns round ticks inside the range', () => {
    const ticks = graticuleTicks(39.379846, 39.513916, 4);
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) {
      expect(tick).toBeGreaterThanOrEqual(39.379846);
      expect(tick).toBeLessThanOrEqual(39.513916);
    }
  });

  it('spaces ticks on a whole number of minutes', () => {
    const ticks = graticuleTicks(39.38, 39.51, 4);
    const stepMinutes = (ticks[1] - ticks[0]) * 60;
    expect(Math.abs(stepMinutes - Math.round(stepMinutes))).toBeLessThan(1e-6);
  });

  it('is empty for an inverted range', () => {
    expect(graticuleTicks(39.5, 39.4)).toEqual([]);
  });
});
