/**
 * The report's full cartographic map page.
 *
 * Everything is SVG drawn from same-origin data: the classified index surface,
 * the GeoJSON outlines and a bundled locator. Nothing is captured from Leaflet
 * and no remote tile is fetched, so the page prints sharp and carries no
 * third-party tile licence into a thesis figure.
 *
 * Note on the index layer: the brief describes cropping a year's overlay PNG
 * using meta.overlays. This project has no overlay PNGs — Cloud Storage was
 * unavailable, so the engine publishes the index as classified vector
 * polygons. Those are clipped to the extent here instead, which meets the same
 * requirement and prints better.
 */

import { MAP_PANEL_TEXT } from '../content/report';
import type { SurfaceClass } from '../services/IndexService';
import {
  chooseScaleBar,
  fitAspect,
  formatDegreesMinutes,
  graticuleTicks,
  mercatorX,
  mercatorY,
  padBounds,
  unionBounds,
  type LngLatBounds,
} from './cartography';

const SVG_NS = 'http://www.w3.org/2000/svg';

export interface MapPanelInput {
  /** Panel heading, e.g. the year. */
  label: string;
  surface?: { geojson: unknown; classes: SurfaceClass[] } | null;
}

export interface MapPageInput {
  bounds: LngLatBounds;
  panels: MapPanelInput[];
  index: string;
  classes: SurfaceClass[];
  title: string;
  subtitles: string[];
  figureNumber: string;
  caption?: string;

  zones?: unknown;
  zoneColors?: Record<string, string>;
  zoneTypes?: Record<string, 'mined' | 'reference'>;
  lease?: unknown;
  tsf?: unknown;
  water?: unknown;
  locator?: unknown;

  author: string;
  generatedAt: string;
  dataVersion: string;
  compositePeriod: string;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function text(
  content: string,
  attrs: Record<string, string | number> = {},
): SVGTextElement {
  const node = svgEl('text', {
    'font-family': 'IBM Plex Sans, system-ui, sans-serif',
    fill: '#1A1A1A',
    ...attrs,
  });
  node.textContent = content;
  return node;
}

type Projector = (lng: number, lat: number) => [number, number];

function projectorFor(
  bounds: LngLatBounds,
  x: number,
  y: number,
  width: number,
  height: number,
): Projector {
  const x0 = mercatorX(bounds.west);
  const y0 = mercatorY(bounds.south);
  const spanX = mercatorX(bounds.east) - x0;
  const spanY = mercatorY(bounds.north) - y0;
  const scaleX = width / spanX;
  const scaleY = height / spanY;
  return (lng, lat) => [
    x + (mercatorX(lng) - x0) * scaleX,
    y + height - (mercatorY(lat) - y0) * scaleY,
  ];
}

function pathData(
  geojson: unknown,
  project: Projector,
  filter?: (props: Record<string, unknown>) => boolean,
): string {
  const features = (
    geojson as {
      features?: Array<{
        properties?: Record<string, unknown>;
        geometry?: { type: string; coordinates: unknown };
      }>;
    }
  )?.features;
  if (!Array.isArray(features)) return '';

  const parts: string[] = [];
  for (const feature of features) {
    if (filter && !filter(feature.properties ?? {})) continue;
    const geometry = feature.geometry;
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
        parts.push(
          `M${ring
            .map(([lng, lat]) => {
              const [px, py] = project(lng, lat);
              return `${px.toFixed(1)},${py.toFixed(1)}`;
            })
            .join('L')}Z`,
        );
      }
    }
  }
  return parts.join('');
}

/** Centroid of a feature's largest ring, for label placement. */
function featureCentroid(
  geojson: unknown,
  zoneId: string,
  project: Projector,
): [number, number] | null {
  const features = (
    geojson as {
      features?: Array<{
        properties?: Record<string, unknown>;
        geometry?: { type: string; coordinates: unknown };
      }>;
    }
  )?.features;
  if (!Array.isArray(features)) return null;

  let best: number[][] | null = null;
  for (const feature of features) {
    if (feature.properties?.zone_id !== zoneId) continue;
    const geometry = feature.geometry;
    if (!geometry) continue;
    const polygons =
      geometry.type === 'Polygon'
        ? [geometry.coordinates as number[][][]]
        : (geometry.coordinates as number[][][][]);
    for (const polygon of polygons) {
      const ring = polygon[0];
      if (ring && (!best || ring.length > best.length)) best = ring;
    }
  }
  if (!best) return null;

  let sx = 0;
  let sy = 0;
  for (const [lng, lat] of best) {
    const [px, py] = project(lng, lat);
    sx += px;
    sy += py;
  }
  return [sx / best.length, sy / best.length];
}

interface PlacedLabel {
  x: number;
  y: number;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  text: string;
  moved: boolean;
}

/**
 * Place zone labels at their centroids, nudging downward where two collide.
 * A label that had to move gets a leader line back to its zone.
 */
function placeLabels(
  candidates: Array<{ text: string; x: number; y: number }>,
): PlacedLabel[] {
  const placed: PlacedLabel[] = [];
  const lineHeight = 13;

  for (const candidate of candidates) {
    const width = candidate.text.length * 5.6 + 8;
    const height = lineHeight;
    let y = candidate.y;
    let moved = false;

    // Step down until this label clears the ones already placed.
    for (let attempt = 0; attempt < 24; attempt += 1) {
      const overlaps = placed.some(
        (other) =>
          Math.abs(other.x - candidate.x) < (other.width + width) / 2 &&
          Math.abs(other.y - y) < height + 2,
      );
      if (!overlaps) break;
      y += lineHeight + 3;
      moved = true;
    }

    placed.push({
      x: candidate.x,
      y,
      width,
      height,
      anchorX: candidate.x,
      anchorY: candidate.y,
      text: candidate.text,
      moved,
    });
  }

  return placed;
}

/** Draw one map panel: surface, outlines, graticule, labels, neat line. */
function drawPanel(
  parent: SVGElement,
  panel: MapPanelInput,
  input: MapPageInput,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const { bounds } = input;
  const project = projectorFor(bounds, x, y, width, height);
  const group = svgEl('g');

  const clipId = `clip-${Math.random().toString(36).slice(2, 9)}`;
  const clip = svgEl('clipPath', { id: clipId });
  clip.appendChild(svgEl('rect', { x, y, width, height }));
  group.appendChild(clip);

  const content = svgEl('g', { 'clip-path': `url(#${clipId})` });
  content.appendChild(svgEl('rect', { x, y, width, height, fill: '#FFFFFF' }));

  // Index surface, one path per palette class.
  if (panel.surface) {
    for (const cls of panel.surface.classes) {
      const d = pathData(panel.surface.geojson, project, (p) => Number(p.c) === cls.c);
      if (d) {
        content.appendChild(
          svgEl('path', { d, fill: cls.color, stroke: cls.color, 'stroke-width': 0.3 }),
        );
      }
    }
  }

  if (input.water) {
    const d = pathData(input.water, project);
    if (d) {
      content.appendChild(
        svgEl('path', { d, fill: '#7A9BB5', 'fill-opacity': 0.55, stroke: '#5E7D94', 'stroke-width': 0.4 }),
      );
    }
  }

  if (input.tsf) {
    const d = pathData(input.tsf, project);
    if (d) {
      content.appendChild(
        svgEl('path', {
          d,
          fill: '#5F5F5A',
          'fill-opacity': 0.18,
          stroke: '#5F5F5A',
          'stroke-width': 1,
          'stroke-dasharray': '3 2',
        }),
      );
    }
  }

  if (input.lease) {
    const d = pathData(input.lease, project);
    if (d) {
      content.appendChild(
        svgEl('path', { d, fill: 'none', stroke: '#1A1A1A', 'stroke-width': 1.4 }),
      );
    }
  }

  // Zone outlines, by zone so each keeps its colour.
  const labelCandidates: Array<{ text: string; x: number; y: number }> = [];
  if (input.zones) {
    const features = (input.zones as { features?: Array<{ properties?: Record<string, unknown> }> })
      .features;
    const ids = [...new Set((features ?? []).map((f) => String(f.properties?.zone_id ?? '')))];

    for (const id of ids) {
      if (!id) continue;
      const d = pathData(input.zones, project, (p) => p.zone_id === id);
      if (!d) continue;
      const colour = input.zoneColors?.[id] ?? '#1A1A1A';
      const isReference = input.zoneTypes?.[id] === 'reference';
      content.appendChild(
        svgEl('path', {
          d,
          fill: 'none',
          stroke: colour,
          'stroke-width': 1.8,
          'stroke-dasharray': isReference ? '5 3' : '0',
          'stroke-linejoin': 'round',
        }),
      );

      const centroid = featureCentroid(input.zones, id, project);
      const name = (features ?? []).find((f) => f.properties?.zone_id === id)?.properties?.name;
      if (centroid && centroid[0] > x && centroid[0] < x + width) {
        labelCandidates.push({ text: String(name ?? id), x: centroid[0], y: centroid[1] });
      }
    }
  }

  group.appendChild(content);

  // ---- graticule ticks on the frame -------------------------------------
  const lngTicks = graticuleTicks(bounds.west, bounds.east, 3);
  const latTicks = graticuleTicks(bounds.south, bounds.north, 3);

  for (const lng of lngTicks) {
    const [px] = project(lng, bounds.south);
    group.appendChild(
      svgEl('line', { x1: px, y1: y + height, x2: px, y2: y + height + 4, stroke: '#1A1A1A', 'stroke-width': 0.8 }),
    );
    // Anchor the end labels inward, or the outermost one is cut by the page.
    const anchor = px > x + width - 26 ? 'end' : px < x + 26 ? 'start' : 'middle';
    group.appendChild(
      text(formatDegreesMinutes(lng, 'lng'), {
        x: px,
        y: y + height + 14,
        'text-anchor': anchor,
        'font-size': 8,
        fill: '#5F5F5A',
      }),
    );
  }

  for (const lat of latTicks) {
    const [, py] = project(bounds.west, lat);
    group.appendChild(
      svgEl('line', { x1: x - 4, y1: py, x2: x, y2: py, stroke: '#1A1A1A', 'stroke-width': 0.8 }),
    );
    const label = text(formatDegreesMinutes(lat, 'lat'), {
      x: x - 6,
      y: py + 3,
      'text-anchor': 'end',
      'font-size': 8,
      fill: '#5F5F5A',
    });
    group.appendChild(label);
  }

  // ---- zone labels, with leader lines where they had to move ------------
  for (const label of placeLabels(labelCandidates)) {
    if (label.moved) {
      group.appendChild(
        svgEl('line', {
          x1: label.anchorX,
          y1: label.anchorY,
          x2: label.x,
          y2: label.y - 4,
          stroke: '#1A1A1A',
          'stroke-width': 0.5,
        }),
      );
    }
    // A halo keeps the text readable over the surface, in colour and in grey.
    const halo = text(label.text, {
      x: label.x,
      y: label.y,
      'text-anchor': 'middle',
      'font-size': 9,
      'font-weight': 600,
      stroke: '#FFFFFF',
      'stroke-width': 3,
      'stroke-linejoin': 'round',
    });
    group.appendChild(halo);
    group.appendChild(
      text(label.text, {
        x: label.x,
        y: label.y,
        'text-anchor': 'middle',
        'font-size': 9,
        'font-weight': 600,
      }),
    );
  }

  // ---- neat line ---------------------------------------------------------
  group.appendChild(
    svgEl('rect', { x, y, width, height, fill: 'none', stroke: '#1A1A1A', 'stroke-width': 1 }),
  );

  if (panel.label) {
    const labelY = y + 16;
    group.appendChild(
      svgEl('rect', { x: x + 6, y: y + 5, width: panel.label.length * 7 + 14, height: 16, fill: '#FFFFFF', stroke: '#1A1A1A', 'stroke-width': 0.6 }),
    );
    group.appendChild(
      text(panel.label, { x: x + 13, y: labelY, 'font-size': 11, 'font-weight': 600 }),
    );
  }

  parent.appendChild(group);
}

function drawNorthArrow(parent: SVGElement, x: number, y: number): void {
  const g = svgEl('g');
  g.appendChild(
    svgEl('path', { d: `M${x},${y} L${x - 6},${y + 20} L${x},${y + 15} L${x + 6},${y + 20} Z`, fill: '#1A1A1A' }),
  );
  g.appendChild(
    text('N', { x, y: y + 33, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 600 }),
  );
  parent.appendChild(g);
}

function drawScaleBar(
  parent: SVGElement,
  bounds: LngLatBounds,
  panelWidth: number,
  x: number,
  y: number,
): void {
  const bar = chooseScaleBar(bounds, panelWidth);
  const g = svgEl('g');
  const segmentWidth = bar.pixels / bar.segments;
  const height = 6;

  for (let i = 0; i < bar.segments; i += 1) {
    g.appendChild(
      svgEl('rect', {
        x: x + i * segmentWidth,
        y,
        width: segmentWidth,
        height,
        fill: i % 2 === 0 ? '#1A1A1A' : '#FFFFFF',
        stroke: '#1A1A1A',
        'stroke-width': 0.6,
      }),
    );
  }

  g.appendChild(text('0', { x, y: y - 4, 'text-anchor': 'middle', 'font-size': 8 }));
  g.appendChild(
    text(bar.label, { x: x + bar.pixels, y: y - 4, 'text-anchor': 'middle', 'font-size': 8 }),
  );
  parent.appendChild(g);
}

function drawLegend(
  parent: SVGElement,
  input: MapPageInput,
  x: number,
  y: number,
  width: number,
): number {
  const g = svgEl('g');
  let cursor = y;

  g.appendChild(text(`${input.index} value`, { x, y: cursor, 'font-size': 9, 'font-weight': 600 }));
  cursor += 8;

  // Continuous ramp from the palette classes.
  const rampWidth = Math.min(150, width);
  const cellWidth = rampWidth / Math.max(1, input.classes.length);
  input.classes.forEach((cls, i) => {
    g.appendChild(
      svgEl('rect', { x: x + i * cellWidth, y: cursor, width: cellWidth, height: 8, fill: cls.color }),
    );
  });
  g.appendChild(
    svgEl('rect', { x, y: cursor, width: rampWidth, height: 8, fill: 'none', stroke: '#1A1A1A', 'stroke-width': 0.5 }),
  );
  cursor += 8;

  if (input.classes.length > 0) {
    g.appendChild(
      text(input.classes[0].min.toFixed(2), { x, y: cursor + 9, 'font-size': 7.5, fill: '#5F5F5A' }),
    );
    g.appendChild(
      text(input.classes[input.classes.length - 1].max.toFixed(2), {
        x: x + rampWidth,
        y: cursor + 9,
        'text-anchor': 'end',
        'font-size': 7.5,
        fill: '#5F5F5A',
      }),
    );
  }
  cursor += 20;

  const symbols: Array<{ label: string; draw: (sx: number, sy: number) => SVGElement }> = [
    {
      label: 'Mined zone',
      draw: (sx, sy) =>
        svgEl('rect', { x: sx, y: sy - 6, width: 14, height: 8, fill: 'none', stroke: '#D55E00', 'stroke-width': 1.6 }),
    },
    {
      label: 'Reference forest',
      draw: (sx, sy) =>
        svgEl('rect', {
          x: sx, y: sy - 6, width: 14, height: 8, fill: 'none', stroke: '#009E73',
          'stroke-width': 1.6, 'stroke-dasharray': '4 2',
        }),
    },
    {
      label: 'Mining lease',
      draw: (sx, sy) =>
        svgEl('rect', { x: sx, y: sy - 6, width: 14, height: 8, fill: 'none', stroke: '#1A1A1A', 'stroke-width': 1.4 }),
    },
    {
      label: 'Tailings dam',
      draw: (sx, sy) =>
        svgEl('rect', {
          x: sx, y: sy - 6, width: 14, height: 8, fill: '#5F5F5A', 'fill-opacity': 0.18,
          stroke: '#5F5F5A', 'stroke-width': 1, 'stroke-dasharray': '3 2',
        }),
    },
    {
      label: 'Water',
      draw: (sx, sy) =>
        svgEl('rect', { x: sx, y: sy - 6, width: 14, height: 8, fill: '#7A9BB5', 'fill-opacity': 0.55, stroke: '#5E7D94', 'stroke-width': 0.5 }),
    },
    {
      label: 'No data / masked',
      draw: (sx, sy) =>
        svgEl('rect', { x: sx, y: sy - 6, width: 14, height: 8, fill: '#FFFFFF', stroke: '#B8B8B2', 'stroke-width': 0.8 }),
    },
  ];

  for (const symbol of symbols) {
    g.appendChild(symbol.draw(x, cursor));
    g.appendChild(text(symbol.label, { x: x + 20, y: cursor, 'font-size': 8 }));
    cursor += 14;
  }

  parent.appendChild(g);
  return cursor;
}

function drawLocator(
  parent: SVGElement,
  input: MapPageInput,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  if (!input.locator) return;

  const g = svgEl('g');
  g.appendChild(svgEl('rect', { x, y, width, height, fill: '#FFFFFF', stroke: '#1A1A1A', 'stroke-width': 0.8 }));

  // Kenya's extent, so the inset always frames the country.
  const kenya: LngLatBounds = { west: 33.8, south: -4.9, east: 42.0, north: 5.6 };
  const project = projectorFor(kenya, x + 4, y + 4, width - 8, height - 8);

  const country = pathData(input.locator, project, (p) => p.id === 'country');
  if (country) {
    g.appendChild(svgEl('path', { d: country, fill: '#EDEDE8', stroke: '#5F5F5A', 'stroke-width': 0.6 }));
  }
  const kwale = pathData(input.locator, project, (p) => p.id === 'kwale');
  if (kwale) {
    g.appendChild(svgEl('path', { d: kwale, fill: '#C7E9C0', stroke: '#1A1A1A', 'stroke-width': 0.6 }));
  }

  // The mapped extent, drawn large enough to be visible at country scale.
  const [bx, by] = project(input.bounds.west, input.bounds.north);
  const [bx2, by2] = project(input.bounds.east, input.bounds.south);
  const boxWidth = Math.max(6, bx2 - bx);
  const boxHeight = Math.max(6, by2 - by);
  g.appendChild(
    svgEl('rect', {
      x: bx - (boxWidth - (bx2 - bx)) / 2,
      y: by - (boxHeight - (by2 - by)) / 2,
      width: boxWidth,
      height: boxHeight,
      fill: 'none',
      stroke: '#D55E00',
      'stroke-width': 1.4,
    }),
  );

  g.appendChild(text('Kenya', { x: x + 6, y: y + 12, 'font-size': 8, 'font-weight': 600 }));
  parent.appendChild(g);
}

/**
 * Build the whole map page as one SVG, sized for A4 portrait at ~96 dpi less
 * 12 mm margins.
 *
 * Portrait puts the map across the full width with the furniture underneath,
 * rather than in a side column: a 15 km-wide study area is taller than it is
 * wide here, so the map gets the page width and the legend, scale, locator
 * and credits sit below it.
 */
export function createMapPage(input: MapPageInput): SVGSVGElement {
  // A4 portrait 210x297 mm, less 12 mm margins, at ~3.78 px/mm.
  const width = 702;
  const height = 1020;

  const svg = svgEl('svg', {
    width,
    height,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': input.title,
    class: 'report-map-page-svg',
  });
  svg.appendChild(svgEl('rect', { x: 0, y: 0, width, height, fill: '#FFFFFF' }));

  // ---- titles ------------------------------------------------------------
  svg.appendChild(text(input.title, { x: 0, y: 20, 'font-size': 15, 'font-weight': 600 }));
  let subtitleY = 36;
  for (const line of input.subtitles) {
    svg.appendChild(text(line, { x: 0, y: subtitleY, 'font-size': 10, fill: '#5F5F5A' }));
    subtitleY += 13;
  }

  // ---- layout ------------------------------------------------------------
  const mapTop = subtitleY + 6;
  const bottomPanelHeight = 74;
  const furnitureHeight = 176;
  const panelGap = 12;
  const mapHeight = height - mapTop - bottomPanelHeight - furnitureHeight - 20;

  // Latitude labels hang off the left edge of the frame, so the map needs a
  // gutter or they are clipped by the page.
  const gutter = 38;
  const rightPad = 8;
  const panelCount = Math.max(1, input.panels.length);
  const panelWidth =
    (width - gutter - rightPad - panelGap * (panelCount - 1)) / panelCount;

  // Both panels share one extent and one scale.
  const fitted = fitAspect(input.bounds, panelWidth / mapHeight);
  const pageInput: MapPageInput = { ...input, bounds: fitted };

  input.panels.forEach((panel, i) => {
    drawPanel(
      svg,
      panel,
      pageInput,
      gutter + i * (panelWidth + panelGap),
      mapTop,
      panelWidth,
      mapHeight,
    );
  });

  // ---- furniture row, under the map -------------------------------------
  const furnitureTop = mapTop + mapHeight + 26;

  // North arrow and scale bar share the left column; the legend starts clear
  // of the widest bar so its label cannot land on the symbol list.
  const legendX = 230;
  drawNorthArrow(svg, 24, furnitureTop);
  drawScaleBar(svg, fitted, panelWidth, 8, furnitureTop + 72);

  drawLegend(svg, pageInput, legendX, furnitureTop + 8, 240);

  // Locator on the right.
  drawLocator(svg, pageInput, width - 190, furnitureTop, 190, 150);

  // ---- bottom panel ------------------------------------------------------
  const panelY = height - bottomPanelHeight;
  svg.appendChild(
    svgEl('rect', {
      x: 0,
      y: panelY,
      width,
      height: bottomPanelHeight,
      fill: '#FAFAF7',
      stroke: '#1A1A1A',
      'stroke-width': 0.8,
    }),
  );

  const column = width / 2 - 10;
  const lines: string[][] = [
    [
      `Data: ${MAP_PANEL_TEXT.dataSource}`,
      `Composite: ${input.compositePeriod}`,
      `Projection: ${MAP_PANEL_TEXT.projection}`,
      `Index: ${input.index}`,
    ],
    [
      `Zone boundaries: ${MAP_PANEL_TEXT.zoneSource}`,
      MAP_PANEL_TEXT.locatorSource,
      `Author: ${input.author}`,
      `Generated: ${input.generatedAt} · Data version: ${input.dataVersion}`,
    ],
  ];

  lines.forEach((group, col) => {
    group.forEach((line, row) => {
      svg.appendChild(
        text(line, {
          x: 8 + col * (column + 8),
          y: panelY + 16 + row * 13,
          'font-size': 7,
          fill: '#1A1A1A',
        }),
      );
    });
  });

  svg.appendChild(
    text(input.figureNumber, {
      x: width - 8,
      y: panelY - 8,
      'text-anchor': 'end',
      'font-size': 9,
      'font-weight': 600,
      fill: '#5F5F5A',
    }),
  );

  return svg;
}

/** Extent for a selection: the zones plus 10 %, or the study area if all. */
export function extentForSelection(
  zoneBounds: LngLatBounds[],
  studyAreaBounds: LngLatBounds | null,
  allSelected: boolean,
): LngLatBounds | null {
  if (allSelected && studyAreaBounds) return studyAreaBounds;
  const union = unionBounds(zoneBounds);
  if (!union) return studyAreaBounds;
  return padBounds(union, 0.1);
}
