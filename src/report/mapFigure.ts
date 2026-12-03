/**
 * The report's map figure, drawn as standalone SVG.
 *
 * Not a screenshot of the Leaflet map. The index surface is already vector, so
 * projecting it straight into an SVG keeps the figure sharp at any print size,
 * avoids canvas capture and tainted-canvas problems, and needs no basemap
 * tiles (which are someone else's copyright and would not be ours to embed in
 * a thesis figure).
 *
 * Web Mercator is used so the shapes match what the on-screen map shows.
 */

import type { SurfaceClass } from '../services/IndexService';

const SVG_NS = 'http://www.w3.org/2000/svg';

export type { LngLatBounds } from './cartography';
import type { LngLatBounds } from './cartography';

export interface MapFigureOptions {
  width: number;
  height: number;
  /** Classified index polygons; features carry `c` (palette class). */
  surface?: unknown;
  classes?: SurfaceClass[];
  /** Zone outlines, drawn over the surface. */
  zones?: unknown;
  zoneColors?: Record<string, string>;
  /** Study-area outline, used for the extent when present. */
  studyArea?: unknown;
  water?: unknown;
  title?: string;
  /** Draw the north arrow and scale bar. Off for the small inset. */
  furniture?: boolean;
}

interface Projector {
  (lng: number, lat: number): [number, number];
}

/**
 * Web Mercator x and y, both in radians.
 *
 * They must share units: taking x in degrees and y in radians collapses the
 * vertical extent by a factor of 57 and the map comes out as a thin strip.
 */
function mercatorX(lng: number): number {
  return (lng * Math.PI) / 180;
}

function mercatorY(lat: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360));
}

function eachPolygon(geojson: unknown, visit: (ring: number[][], isHole: boolean) => void): void {
  const features = (geojson as { features?: Array<{ geometry?: { type: string; coordinates: unknown } }> })
    ?.features;
  if (!Array.isArray(features)) return;

  for (const feature of features) {
    const geometry = feature?.geometry;
    if (!geometry) continue;
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates as number[][][]]
        : geometry.type === 'MultiPolygon'
          ? (geometry.coordinates as number[][][][])
          : [];
    for (const polygon of polygons) {
      polygon.forEach((ring, i) => visit(ring, i > 0));
    }
  }
}

/** Bounding box of every coordinate in a GeoJSON object. */
export function boundsOf(geojson: unknown): LngLatBounds | null {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;

  eachPolygon(geojson, (ring) => {
    for (const [lng, lat] of ring) {
      if (lng < west) west = lng;
      if (lng > east) east = lng;
      if (lat < south) south = lat;
      if (lat > north) north = lat;
    }
  });

  return Number.isFinite(west) ? { west, south, east, north } : null;
}

export function makeProjector(
  bounds: LngLatBounds,
  width: number,
  height: number,
  pad: number,
): { project: Projector; scale: number } {
  const x0 = mercatorX(bounds.west);
  const x1 = mercatorX(bounds.east);
  const y0 = mercatorY(bounds.south);
  const y1 = mercatorY(bounds.north);

  const spanX = x1 - x0 || 1e-6;
  const spanY = y1 - y0 || 1e-6;

  // One scale for both axes, so the figure is not stretched.
  const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;

  return {
    scale,
    project: (lng, lat) => [
      offsetX + (mercatorX(lng) - x0) * scale,
      height - offsetY - (mercatorY(lat) - y0) * scale,
    ],
  };
}

function pathFor(geojson: unknown, project: Projector, filter?: (props: Record<string, unknown>) => boolean): string {
  const parts: string[] = [];
  const features = (geojson as { features?: Array<{ properties?: Record<string, unknown>; geometry?: { type: string; coordinates: unknown } }> })
    ?.features;
  if (!Array.isArray(features)) return '';

  for (const feature of features) {
    if (filter && !filter(feature.properties ?? {})) continue;
    const geometry = feature?.geometry;
    if (!geometry) continue;
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates as number[][][]]
        : geometry.type === 'MultiPolygon'
          ? (geometry.coordinates as number[][][][])
          : [];

    for (const polygon of polygons) {
      for (const ring of polygon) {
        if (ring.length < 2) continue;
        const points = ring.map(([lng, lat]) => {
          const [x, y] = project(lng, lat);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        });
        parts.push(`M${points.join('L')}Z`);
      }
    }
  }
  return parts.join('');
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

/** Metres per degree of longitude at a given latitude. */
function metresPerDegreeLng(lat: number): number {
  return 111_320 * Math.cos((lat * Math.PI) / 180);
}

/** A rounded distance that fits in about a fifth of the figure width. */
function niceScaleLength(metres: number): number {
  const candidates = [100, 250, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000];
  return candidates.reduce((best, c) => (Math.abs(c - metres) < Math.abs(best - metres) ? c : best));
}

/**
 * Build the figure. Returns an <svg> element ready to insert.
 */
export function createMapFigure(options: MapFigureOptions): SVGSVGElement {
  const { width, height, furniture = true } = options;
  const pad = furniture ? 8 : 4;

  const svg = svgEl('svg', {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': options.title ?? 'Index map',
  });

  const extent =
    boundsOf(options.studyArea) ?? boundsOf(options.zones) ?? boundsOf(options.surface);
  if (!extent) return svg;

  const { project, scale } = makeProjector(extent, width, height, pad);

  svg.appendChild(svgEl('rect', { x: 0, y: 0, width, height, fill: '#FAFAF7' }));

  // ---- classified index surface, one path per palette class --------------
  if (options.surface && options.classes?.length) {
    for (const cls of options.classes) {
      const d = pathFor(options.surface, project, (props) => Number(props.c) === cls.c);
      if (!d) continue;
      svg.appendChild(svgEl('path', { d, fill: cls.color, stroke: cls.color, 'stroke-width': 0.3 }));
    }
  }

  if (options.water) {
    const d = pathFor(options.water, project);
    if (d) svg.appendChild(svgEl('path', { d, fill: '#7A9BB5', 'fill-opacity': 0.5, stroke: 'none' }));
  }

  if (options.studyArea) {
    const d = pathFor(options.studyArea, project);
    if (d) {
      svg.appendChild(
        svgEl('path', { d, fill: 'none', stroke: '#3D3D38', 'stroke-width': 1, 'stroke-dasharray': '5 3' }),
      );
    }
  }

  // ---- zone outlines -----------------------------------------------------
  if (options.zones) {
    const colors = options.zoneColors ?? {};
    const features = (options.zones as { features?: Array<{ properties?: Record<string, unknown> }> })
      .features;
    const ids = [...new Set((features ?? []).map((f) => String(f.properties?.zone_id ?? '')))];

    for (const id of ids) {
      if (!id) continue;
      const d = pathFor(options.zones, project, (props) => props.zone_id === id);
      if (!d) continue;
      svg.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: colors[id] ?? '#1A1A1A',
          'stroke-width': 1.6,
          'stroke-linejoin': 'round',
        }),
      );
    }
  }

  if (!furniture) return svg;

  // ---- north arrow -------------------------------------------------------
  const nx = width - 22;
  const ny = 16;
  const arrow = svgEl('g', {});
  arrow.appendChild(
    svgEl('path', {
      d: `M${nx},${ny} L${nx - 5},${ny + 16} L${nx},${ny + 12} L${nx + 5},${ny + 16} Z`,
      fill: '#1A1A1A',
    }),
  );
  const nLabel = svgEl('text', {
    x: nx,
    y: ny + 28,
    'text-anchor': 'middle',
    'font-size': 9,
    'font-family': 'IBM Plex Sans, sans-serif',
    fill: '#1A1A1A',
  });
  nLabel.textContent = 'N';
  arrow.appendChild(nLabel);
  svg.appendChild(arrow);

  // ---- scale bar ---------------------------------------------------------
  const midLat = (extent.north + extent.south) / 2;
  // scale is pixels per radian of longitude; convert through degrees.
  const degreesPerPixel = (1 / scale) * (180 / Math.PI);
  const metresPerPixel = degreesPerPixel * metresPerDegreeLng(midLat);
  const target = niceScaleLength(metresPerPixel * (width / 5));
  const barPx = target / metresPerPixel;

  const barY = height - 16;
  svg.appendChild(
    svgEl('rect', { x: 10, y: barY, width: barPx, height: 4, fill: '#1A1A1A' }),
  );
  const scaleLabel = svgEl('text', {
    x: 10,
    y: barY - 4,
    'font-size': 9,
    'font-family': 'IBM Plex Mono, monospace',
    fill: '#1A1A1A',
  });
  scaleLabel.textContent = target >= 1000 ? `${target / 1000} km` : `${target} m`;
  svg.appendChild(scaleLabel);

  return svg;
}

/** A compact legend for the figure's palette classes. */
export function createMapLegend(classes: SurfaceClass[], index: string): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'report-map-legend';

  const label = document.createElement('span');
  label.className = 'label';
  label.textContent = `${index} class`;
  wrapper.appendChild(label);

  const strip = document.createElement('div');
  strip.className = 'report-legend-strip';
  for (const cls of classes) {
    const cell = document.createElement('span');
    cell.className = 'report-legend-cell';
    cell.style.background = cls.color;
    cell.title = `${cls.min.toFixed(2)} to ${cls.max.toFixed(2)}`;
    strip.appendChild(cell);
  }
  wrapper.appendChild(strip);

  const ticks = document.createElement('div');
  ticks.className = 'report-legend-ticks';
  if (classes.length > 0) {
    const first = document.createElement('span');
    first.textContent = classes[0].min.toFixed(2);
    const last = document.createElement('span');
    last.textContent = classes[classes.length - 1].max.toFixed(2);
    ticks.append(first, last);
  }
  wrapper.appendChild(ticks);

  return wrapper;
}
