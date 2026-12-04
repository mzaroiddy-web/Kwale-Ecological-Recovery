/**
 * Fig. 1 — mean index per zone over time (NDVI, SAVI, LST °C),
 * or annual CHIRPS rainfall anomaly (%) when CHIRPS is selected.
 */

import * as Plot from '@observablehq/plot';
import { INDEX_DOMAIN } from '../config/palette';
import type { ChirpsRow } from '../services/chirps';
import type { IndexName } from '../services/IndexService';
import type { ReferenceBandPoint, SeriesPoint } from '../state/selectors';
import { needsDarkOutline } from '../utils/color';
import { formatIndex } from '../utils/format';

export interface TrendsChartInput {
  index: IndexName;
  points: SeriesPoint[];
  band: ReferenceBandPoint[];
  chirpsRows?: ChirpsRow[];
  selectedYear: number;
  selectedZoneId: string | null;
  width: number;
  /** Draw the hollow ring on low-quality points. */
  ringLowQuality?: boolean;
}

const REFERENCE_BAND_COLOR = '#009E73';
const FALLBACK_DOMAINS: Record<IndexName, [number, number]> = {
  NDVI: [-0.1, 0.9],
  SAVI: [-0.1, 1.0],
  LST: [24, 42],
  CHIRPS: [-35, 40],
};

function domainFor(index: IndexName, values: number[]): [number, number] {
  const base =
    (INDEX_DOMAIN as Partial<Record<IndexName, [number, number]>>)[index] ??
    FALLBACK_DOMAINS[index];
  if (values.length === 0) return base;

  // Keep map colour domains anchored, while expanding chart y-axes if hot bare
  // sand LST (> 38 °C) or extreme rainfall anomalies exceed the default range.
  if (index === 'LST') {
    const lo = Math.min(base[0], Math.floor(Math.min(...values) - 1));
    const hi = Math.max(base[1], Math.ceil(Math.max(...values) + 1));
    return [lo, hi];
  }
  if (index === 'CHIRPS') {
    const lo = Math.min(base[0], Math.floor(Math.min(...values) - 5));
    const hi = Math.max(base[1], Math.ceil(Math.max(...values) + 5));
    return [lo, hi];
  }
  return base;
}

function formatValue(val: number | null, index: IndexName): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (index === 'LST') return `${val.toFixed(1)} °C`;
  if (index === 'CHIRPS') return `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;
  return formatIndex(val);
}

function chirpsTrendsChart(input: TrendsChartInput): SVGSVGElement | HTMLElement {
  const { chirpsRows = [], selectedYear, width } = input;
  const domain = domainFor('CHIRPS', chirpsRows.map((r) => r.anomalyPct));

  return Plot.plot({
    width,
    height: Math.max(220, Math.min(300, width * 0.62)),
    marginLeft: 48,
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
      label: 'CHIRPS Rainfall Anomaly (%)',
      domain,
      labelAnchor: 'top',
      tickFormat: (d: number) => `${d > 0 ? '+' : ''}${d}%`,
      grid: false,
    },
    marks: [
      Plot.gridY({ stroke: '#D9D9D4', strokeOpacity: 1 }),
      Plot.barY(chirpsRows, {
        x: 'year',
        y: 'anomalyPct',
        fill: (d: ChirpsRow) => (d.anomalyPct >= 0 ? '#1D4ED8' : '#B45309'),
        fillOpacity: (d: ChirpsRow) => (d.year === selectedYear ? 1 : 0.72),
        title: (d: ChirpsRow) =>
          `${d.year} (${d.regime})\nRainfall: ${d.rainfallMm.toFixed(0)} mm\nAnomaly: ${formatValue(d.anomalyPct, 'CHIRPS')}`,
      }),
      Plot.ruleY([0], { stroke: '#1A1A1A', strokeWidth: 1.25 }),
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
    ],
    ariaLabel: 'Fig. 1. Annual CHIRPS rainfall anomaly (%) over time.',
  });
}

export function trendsChart(input: TrendsChartInput): SVGSVGElement | HTMLElement {
  if (input.index === 'CHIRPS') {
    return chirpsTrendsChart(input);
  }

  const { index, points, band, selectedYear, selectedZoneId, width } = input;
  const numericValues = points
    .map((p) => p.mean)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const domain = domainFor(index, numericValues);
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

    // Dark halo under light zone colours so they remain visible on paper.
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
        `${d.zoneName}\n${d.year}: ${formatValue(d.mean, index)}${d.lowQuality ? '\nlow data quality' : ''}`,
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

    Plot.ruleY([domain[0]], { stroke: '#1A1A1A', strokeWidth: 1 }),
  ];

  const yLabel = index === 'LST' ? 'Mean LST (°C)' : `Mean ${index}`;

  return Plot.plot({
    width,
    height: Math.max(220, Math.min(300, width * 0.62)),
    marginLeft: index === 'LST' ? 48 : 44,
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
      label: yLabel,
      domain,
      labelAnchor: 'top',
      tickFormat: (d: number) => formatValue(d, index),
      grid: false,
    },
    marks: marks.filter((mark): mark is Plot.Markish => mark !== null),
    ariaLabel: `Fig. 1. ${yLabel} per zone over time.`,
  });
}

/** Text alternative for screen readers; also useful in a caption. */
export function trendsSummary(input: TrendsChartInput): string {
  const { index, points, chirpsRows = [], selectedYear } = input;

  if (index === 'CHIRPS') {
    if (chirpsRows.length === 0) {
      return 'Fig. 1 has no data: CHIRPS rainfall anomaly records have not loaded yet.';
    }
    const driest = chirpsRows.reduce((a, b) => (b.anomalyPct < a.anomalyPct ? b : a));
    const wettest = chirpsRows.reduce((a, b) => (b.anomalyPct > a.anomalyPct ? b : a));
    const atSelected = chirpsRows.find((r) => r.year === selectedYear);
    return (
      `Fig. 1. Annual CHIRPS rainfall anomaly (%). Driest year: ${driest.year} ` +
      `(${formatValue(driest.anomalyPct, 'CHIRPS')}, ${driest.rainfallMm.toFixed(0)} mm). ` +
      `Wettest year: ${wettest.year} (${formatValue(wettest.anomalyPct, 'CHIRPS')}, ` +
      `${wettest.rainfallMm.toFixed(0)} mm)` +
      (atSelected
        ? `. Selected year ${selectedYear}: ${formatValue(atSelected.anomalyPct, 'CHIRPS')} (${atSelected.regime}).`
        : '.')
    );
  }

  if (points.length === 0) {
    return `Fig. 1 has no data: no zone boundary is available yet, so no ${index} series can be drawn.`;
  }

  const byZone = new Map<string, SeriesPoint[]>();
  for (const point of points) {
    const list = byZone.get(point.zoneId) ?? [];
    list.push(point);
    byZone.set(point.zoneId, list);
  }

  const isLst = index === 'LST';
  const parts: string[] = [];
  for (const [, series] of byZone) {
    const sorted = [...series].sort((a, b) => a.year - b.year);
    const withValues = sorted.filter((p) => p.mean !== null);
    if (withValues.length === 0) continue;
    const first = withValues[0];
    const last = withValues[withValues.length - 1];
    const extreme = isLst
      ? withValues.reduce((max, p) => ((p.mean ?? -Infinity) > (max.mean ?? -Infinity) ? p : max))
      : withValues.reduce((min, p) => ((p.mean ?? Infinity) < (min.mean ?? Infinity) ? p : min));
    const atSelected = sorted.find((p) => p.year === selectedYear);
    parts.push(
      `${first.zoneName} (${first.type}): ${formatValue(first.mean, index)} in ${first.year}, ` +
        `${isLst ? 'warmest' : 'lowest'} ${formatValue(extreme.mean, index)} in ${extreme.year}, ` +
        `${formatValue(last.mean, index)} in ${last.year}` +
        (atSelected ? `, ${formatValue(atSelected.mean, index)} in the selected year ${selectedYear}` : ''),
    );
  }

  return `Fig. 1. Mean ${index} per zone, one line per zone. ${parts.join('. ')}.`;
}
