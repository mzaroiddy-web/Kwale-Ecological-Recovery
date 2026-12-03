/**
 * Fig. 2 — recovery ratio per mined zone over time.
 *
 * ratio = mined-zone mean / mean of the reference forests in the same year.
 * A dashed rule at 1.0 marks the reference level.
 */

import * as Plot from '@observablehq/plot';
import { needsDarkOutline } from '../utils/color';
import type { RecoveryPoint } from '../state/selectors';
import { formatRatio } from '../utils/format';

export interface RecoveryChartInput {
  points: RecoveryPoint[];
  selectedYear: number;
  selectedZoneId: string | null;
  width: number;
  /** Y-axis label; the baseline figure uses a different denominator. */
  yLabel?: string;
  /** Label on the dashed 1.0 rule. */
  referenceLabel?: string;
  /** Draw the hollow ring on low-quality points. */
  ringLowQuality?: boolean;
}

export function recoveryChart(input: RecoveryChartInput): SVGSVGElement | HTMLElement {
  const {
    points,
    selectedYear,
    selectedZoneId,
    width,
    yLabel = 'Recovery ratio (zone ÷ reference)',
    referenceLabel = 'reference level',
  } = input;
  const emphasis = (zoneId: string) =>
    selectedZoneId === null || selectedZoneId === zoneId ? 1 : 0.28;

  const values = points.map((p) => p.ratio).filter((v): v is number => v !== null);
  const upper = Math.max(1.15, ...values.map((v) => v * 1.08));

  return Plot.plot({
    width,
    height: Math.max(200, Math.min(280, width * 0.56)),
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
      label: yLabel,
      domain: [0, upper],
      labelAnchor: 'top',
      tickFormat: (d: number) => formatRatio(d),
    },
    marks: [
      Plot.gridY({ stroke: '#D9D9D4', strokeOpacity: 1 }),

      // Reference level.
      Plot.ruleY([1], { stroke: '#1A1A1A', strokeDasharray: '5 3', strokeWidth: 1.25 }),
      Plot.text([{ y: 1 }], {
        y: 'y',
        frameAnchor: 'right',
        dy: -8,
        dx: -2,
        text: () => referenceLabel,
        fill: '#5F5F5A',
        fontSize: 10,
        textAnchor: 'end',
      }),

      // Dark halo under light colours; see the note in trends.ts.
      Plot.line(
        points.filter((p) => needsDarkOutline(p.color)),
        {
          x: 'year',
          y: 'ratio',
          z: 'zoneId',
          stroke: '#1A1A1A',
          strokeWidth: 3.4,
          strokeOpacity: (d: RecoveryPoint) => emphasis(d.zoneId),
        },
      ),
      Plot.line(points, {
        x: 'year',
        y: 'ratio',
        z: 'zoneId',
        stroke: 'color',
        strokeWidth: 1.75,
        strokeOpacity: (d: RecoveryPoint) => emphasis(d.zoneId),
      }),
      Plot.dot(points, {
        x: 'year',
        y: 'ratio',
        fill: 'color',
        stroke: (d: RecoveryPoint) => (needsDarkOutline(d.color) ? '#1A1A1A' : 'none'),
        strokeWidth: 0.8,
        r: 2.6,
        fillOpacity: (d: RecoveryPoint) => emphasis(d.zoneId),
        title: (d: RecoveryPoint) =>
          `${d.zoneName}\n${d.year}: ${formatRatio(d.ratio)}${d.lowQuality ? '\nlow data quality' : ''}`,
      }),
      ...(input.ringLowQuality === false
        ? []
        : [
            Plot.dot(
              points.filter((p) => p.lowQuality && p.ratio !== null),
              { x: 'year', y: 'ratio', stroke: '#8A5A00', r: 4.5, strokeWidth: 1 },
            ),
          ]),

      Plot.ruleX([selectedYear], { stroke: '#1F4E79', strokeWidth: 1.25 }),
      Plot.ruleY([0], { stroke: '#1A1A1A', strokeWidth: 1 }),
    ],
    ariaLabel: 'Fig. 2. Recovery ratio per mined zone over time.',
  });
}

export function recoverySummary(input: RecoveryChartInput): string {
  const { points, selectedYear } = input;
  if (points.length === 0) {
    return 'Fig. 2 has no data: the recovery ratio needs at least one mined zone and one reference forest with a delivered boundary.';
  }

  const byZone = new Map<string, RecoveryPoint[]>();
  for (const point of points) {
    const list = byZone.get(point.zoneId) ?? [];
    list.push(point);
    byZone.set(point.zoneId, list);
  }

  const parts: string[] = [];
  for (const [, series] of byZone) {
    const withValues = series.filter((p) => p.ratio !== null).sort((a, b) => a.year - b.year);
    if (withValues.length === 0) continue;
    const last = withValues[withValues.length - 1];
    const atSelected = series.find((p) => p.year === selectedYear);
    parts.push(
      `${last.zoneName}: ${formatRatio(last.ratio)} of the reference level in ${last.year}` +
        (atSelected ? `, ${formatRatio(atSelected.ratio)} in the selected year ${selectedYear}` : ''),
    );
  }

  return `Fig. 2. Recovery ratio per mined zone, where 1.0 is the reference-forest level. ${parts.join('. ')}.`;
}
