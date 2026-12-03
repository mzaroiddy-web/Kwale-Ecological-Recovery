/**
 * Fig. 1 — mean index per zone over time.
 *
 * Mined zones are drawn as lines with points. Reference forests are summarised
 * as a shaded min-max band plus a mean line, which keeps the figure readable
 * when several forests are available. The selected year is marked with a
 * vertical rule, and the selected zone is emphasised.
 */

import * as Plot from '@observablehq/plot';
import { INDEX_DOMAIN } from '../config/palette';
import type { IndexName } from '../services/IndexService';
import type { ReferenceBandPoint, SeriesPoint } from '../state/selectors';
import { needsDarkOutline } from '../utils/color';
import { formatIndex } from '../utils/format';

export interface TrendsChartInput {
  index: IndexName;
  points: SeriesPoint[];
  band: ReferenceBandPoint[];
  selectedYear: number;
  selectedZoneId: string | null;
  width: number;
  /** Draw the hollow ring on low-quality points. */
  ringLowQuality?: boolean;
}

const REFERENCE_BAND_COLOR = '#009E73';

export function trendsChart(input: TrendsChartInput): (SVGSVGElement | HTMLElement) {
  const { index, points, band, selectedYear, selectedZoneId, width } = input;
  const minedPoints = points.filter((p) => p.type === 'mined');
  const referencePoints = points.filter((p) => p.type === 'reference');

  const emphasis = (zoneId: string) =>
    selectedZoneId === null || selectedZoneId === zoneId ? 1 : 0.28;

  const marks: Plot.Markish[] = [
    Plot.gridY({ stroke: '#D9D9D4', strokeOpacity: 1 }),

    // Reference envelope: min-max band plus its mean.
    band.length > 0
      ? Plot.areaY(band, {
          x: 'year',
          y1: 'min',
          y2: 'max',
          fill: REFERENCE_BAND_COLOR,
          fillOpacity: 0.16,
        })
      : null,
    band.length > 0
      ? Plot.line(band, {
          x: 'year',
          y: 'mean',
          stroke: REFERENCE_BAND_COLOR,
          strokeWidth: 1.75,
        })
      : null,

    // Individual reference forests, thin, for traceability.
    referencePoints.length > 0
      ? Plot.line(referencePoints, {
          x: 'year',
          y: 'mean',
          z: 'zoneId',
          stroke: 'color',
          strokeWidth: 1,
          strokeOpacity: 0.55,
        })
      : null,

    // Light zone colours (Okabe-Ito yellow) vanish as a thin line on paper, so
    // they get a dark halo drawn underneath rather than a different colour:
    // the palette has to stay colour-blind safe and match the printed figures.
    Plot.line(
      minedPoints.filter((p) => needsDarkOutline(p.color)),
      {
        x: 'year',
        y: 'mean',
        z: 'zoneId',
        stroke: '#1A1A1A',
        strokeWidth: 3.4,
        strokeOpacity: (d: SeriesPoint) => emphasis(d.zoneId),
      },
    ),

    // Mined zones.
    Plot.line(minedPoints, {
      x: 'year',
      y: 'mean',
      z: 'zoneId',
      stroke: 'color',
      strokeWidth: 1.75,
      strokeOpacity: (d: SeriesPoint) => emphasis(d.zoneId),
    }),
    Plot.dot(minedPoints, {
      x: 'year',
      y: 'mean',
      fill: 'color',
      stroke: (d: SeriesPoint) => (needsDarkOutline(d.color) ? '#1A1A1A' : 'none'),
      strokeWidth: 0.8,
      r: 2.6,
      fillOpacity: (d: SeriesPoint) => emphasis(d.zoneId),
      title: (d: SeriesPoint) =>
        `${d.zoneName}\n${d.year}: ${formatIndex(d.mean)}${d.lowQuality ? '\nlow data quality' : ''}`,
    }),

    // Low-quality years get a hollow ring so they are visible in print too.
    input.ringLowQuality === false
      ? null
      : Plot.dot(
          points.filter((p) => p.lowQuality && p.mean !== null),
          { x: 'year', y: 'mean', stroke: '#8A5A00', r: 4.5, strokeWidth: 1 },
        ),

    // Selected year.
    Plot.ruleX([selectedYear], { stroke: '#1F4E79', strokeWidth: 1.25 }),
    Plot.text([{ year: selectedYear }], {
      x: 'year',
      frameAnchor: 'top',
      dy: -6,
      text: () => String(selectedYear),
      fill: '#1F4E79',
      fontFamily: 'IBM Plex Mono, monospace',
      fontSize: 10,
    }),

    Plot.ruleY([INDEX_DOMAIN[index][0]], { stroke: '#1A1A1A', strokeWidth: 1 }),
  ];

  return Plot.plot({
    width,
    height: Math.max(220, Math.min(300, width * 0.62)),
    marginLeft: 44,
    marginBottom: 32,
    marginTop: 18,
    marginRight: 12,
    style: {
      background: 'transparent',
      color: '#1A1A1A',
      fontFamily: 'IBM Plex Sans, system-ui, sans-serif',
      fontSize: '11px',
    },
    x: {
      label: 'Year',
      interval: 1,
      tickFormat: (d: number) => String(d),
      labelAnchor: 'right',
      labelOffset: 28,
    },
    y: {
      label: `Mean ${index}`,
      domain: INDEX_DOMAIN[index],
      labelAnchor: 'top',
      tickFormat: (d: number) => formatIndex(d),
      grid: false,
    },
    marks: marks.filter((mark): mark is Plot.Markish => mark !== null),
    ariaLabel: `Fig. 1. Mean ${index} per zone over time.`,
  });
}

/** Text alternative for screen readers; also useful in a caption. */
export function trendsSummary(input: TrendsChartInput): string {
  const { index, points, selectedYear } = input;
  if (points.length === 0) {
    return `Fig. 1 has no data: no zone boundary is available yet, so no ${index} series can be drawn.`;
  }

  const byZone = new Map<string, SeriesPoint[]>();
  for (const point of points) {
    const list = byZone.get(point.zoneId) ?? [];
    list.push(point);
    byZone.set(point.zoneId, list);
  }

  const parts: string[] = [];
  for (const [, series] of byZone) {
    const sorted = [...series].sort((a, b) => a.year - b.year);
    const withValues = sorted.filter((p) => p.mean !== null);
    if (withValues.length === 0) continue;
    const first = withValues[0];
    const last = withValues[withValues.length - 1];
    const lowest = withValues.reduce((min, p) => ((p.mean ?? 1) < (min.mean ?? 1) ? p : min));
    const atSelected = sorted.find((p) => p.year === selectedYear);
    parts.push(
      `${first.zoneName} (${first.type}): ${formatIndex(first.mean)} in ${first.year}, ` +
        `lowest ${formatIndex(lowest.mean)} in ${lowest.year}, ` +
        `${formatIndex(last.mean)} in ${last.year}` +
        (atSelected ? `, ${formatIndex(atSelected.mean)} in the selected year ${selectedYear}` : ''),
    );
  }

  return `Fig. 1. Mean ${index} per zone, one line per zone. ${parts.join('. ')}.`;
}
