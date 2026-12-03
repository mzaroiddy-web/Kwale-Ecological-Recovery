import { describe, expect, it } from 'vitest';
import { boundsOf, makeProjector } from '../mapFigure';

const polygon = (coords: number[][]) => ({
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [coords] } },
  ],
});

describe('boundsOf', () => {
  it('finds the extent of a polygon', () => {
    const b = boundsOf(polygon([[39.38, -4.31], [39.51, -4.31], [39.51, -4.50], [39.38, -4.31]]));
    expect(b).toEqual({ west: 39.38, south: -4.5, east: 39.51, north: -4.31 });
  });

  it('spans a MultiPolygon', () => {
    const b = boundsOf({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'MultiPolygon',
            coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[5, 5], [6, 5], [6, 6], [5, 5]]]],
          },
        },
      ],
    });
    expect(b).toEqual({ west: 0, south: 0, east: 6, north: 6 });
  });

  it('is null for nothing drawable', () => {
    expect(boundsOf({ type: 'FeatureCollection', features: [] })).toBeNull();
    expect(boundsOf(undefined)).toBeNull();
  });
});

describe('makeProjector', () => {
  // Near the equator a degree of longitude and a degree of latitude are
  // almost the same distance, so a square extent must project to a square.
  // Mixing degrees for x with Mercator radians for y collapsed the vertical
  // extent by ~57x and drew the map as a thin strip.
  const square = { west: 39.0, east: 39.2, south: -4.5, north: -4.3 };

  it('keeps a square extent square', () => {
    const { project } = makeProjector(square, 400, 400, 0);
    const [x0, y0] = project(square.west, square.south);
    const [x1, y1] = project(square.east, square.north);
    const ratio = Math.abs(x1 - x0) / Math.abs(y1 - y0);
    expect(ratio).toBeGreaterThan(0.98);
    expect(ratio).toBeLessThan(1.02);
  });

  it('fills most of the canvas rather than a sliver', () => {
    const { project } = makeProjector(square, 400, 400, 0);
    const [, yTop] = project(square.west, square.north);
    const [, yBottom] = project(square.west, square.south);
    expect(Math.abs(yBottom - yTop)).toBeGreaterThan(380);
  });

  it('puts north at the top and east to the right', () => {
    const { project } = makeProjector(square, 400, 400, 0);
    const [xWest] = project(square.west, -4.4);
    const [xEast] = project(square.east, -4.4);
    const [, yNorth] = project(39.1, square.north);
    const [, ySouth] = project(39.1, square.south);
    expect(xEast).toBeGreaterThan(xWest);
    expect(yNorth).toBeLessThan(ySouth);
  });

  it('honours the padding', () => {
    const { project } = makeProjector(square, 400, 400, 20);
    const [x] = project(square.west, -4.4);
    expect(x).toBeGreaterThanOrEqual(19);
  });

  it('fits a wide extent to the width', () => {
    const wide = { west: 0, east: 10, south: -1, north: 1 };
    const { project } = makeProjector(wide, 400, 200, 0);
    const [xa] = project(wide.west, 0);
    const [xb] = project(wide.east, 0);
    expect(Math.abs(xb - xa)).toBeLessThanOrEqual(400.5);
  });
});
