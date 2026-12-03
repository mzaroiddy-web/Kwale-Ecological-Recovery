/**
 * The app's chart specs.
 *
 * Each one adapts the existing plot builders to the shared ChartSpec, so the
 * panel and the enlarged view both get the crosshair, the legend toggles, the
 * exports and the keyboard handling without duplicating anything.
 */

import { seasonWindowLabel } from '../config/app';
import { RECOVERY_CLASS_NOTE, recoveryClassLegend } from '../config/report';
import type { AppController } from '../state/controller';
import {
  baselineSeries,
  drawnZones,
  minedZones,
  recoverySeries,
  referenceBand,
  trendSeries,
  type RecoveryPoint,
} from '../state/selectors';
import { formatFraction, formatIndex } from '../utils/format';
import { recoveryChart, recoverySummary } from './recovery';
import { trendsChart, trendsSummary } from './trends';
import type { ChartRenderOptions, ChartSeries, ChartSpec } from './chartSpec';

/** Limit a series to the zoom window and the visible zones. */
function windowed(points: Array<{ year: number }>, options: ChartRenderOptions) {
  if (!options.yearRange) return points;
  const [lo, hi] = options.yearRange;
  return points.filter((p) => p.year >= lo && p.year <= hi);
}

function ratioSeries(
  points: RecoveryPoint[],
  options: ChartRenderOptions,
): ChartSeries[] {
  const byZone = new Map<string, RecoveryPoint[]>();
  for (const point of points) {
    const list = byZone.get(point.zoneId) ?? [];
    list.push(point);
    byZone.set(point.zoneId, list);
  }

  return [...byZone.entries()].map(([zoneId, list]) => ({
    zoneId,
    label: list[0].zoneName,
    color: list[0].color,
    type: 'mined' as const,
    points: (windowed(list, options) as RecoveryPoint[]).map((p) => ({
      year: p.year,
      value: p.ratio,
      lowQuality: p.lowQuality,
    })),
  }));
}

/** Fig. 1: mean index per zone over time. */
export function trendsSpec(controller: AppController): ChartSpec {
  return {
    id: 'trends',
    figureNumber: 'Fig. 1.',
    title: `Mean ${controller.state.index} per zone`,
    valueLabel: (o) => o.index,

    series: (o) => {
      const state = controller.state;
      const zones = new Map(drawnZones(state).map((z) => [z.id, z]));
      const byZone = new Map<string, ChartSeries>();

      for (const point of trendSeries(state)) {
        const zone = zones.get(point.zoneId);
        if (!zone) continue;
        const existing = byZone.get(point.zoneId) ?? {
          zoneId: point.zoneId,
          label: point.zoneName,
          color: point.color,
          type: zone.type,
          points: [],
        };
        existing.points.push({
          year: point.year,
          value: point.mean,
          lowQuality: point.lowQuality,
          detail:
            point.sd === null
              ? undefined
              : `± ${formatIndex(point.sd)}${point.lowQuality ? '' : ''}`,
        });
        byZone.set(point.zoneId, existing);
      }

      return [...byZone.values()].map((s) => ({ ...s, points: windowed(s.points, o) as typeof s.points }));
    },

    render: (o) => {
      const state = controller.state;
      const points = trendSeries(state).filter((p) => !o.hidden.has(p.zoneId));
      const inWindow = o.yearRange
        ? points.filter((p) => p.year >= o.yearRange![0] && p.year <= o.yearRange![1])
        : points;
      if (inWindow.length === 0) return null;

      const band = o.yearRange
        ? referenceBand(state).filter(
            (b) => b.year >= o.yearRange![0] && b.year <= o.yearRange![1],
          )
        : referenceBand(state);

      return trendsChart({
        index: o.index,
        points: o.lowQualityMode === 'hide'
          ? inWindow.map((p) => (p.lowQuality ? { ...p, mean: null } : p))
          : inWindow,
        band,
        selectedYear: o.selectedYear,
        selectedZoneId: o.emphasis,
        width: o.width,
        ringLowQuality: o.lowQualityMode === 'ring',
      });
    },

    caption: (o) => {
      const range = o.yearRange ? `${o.yearRange[0]}–${o.yearRange[1]}` : 'all years';
      const hidden = o.hidden.size > 0 ? ` ${o.hidden.size} zone(s) hidden.` : '';
      return (
        `Mean ${o.index} per zone, dry season (${seasonWindowLabel()}), Landsat 30 m, ${range}. ` +
        'Reference forests are shown as a shaded min–max band with a mean line. ' +
        `Vertical rule: selected year (${o.selectedYear}).` +
        (o.lowQualityMode === 'ring'
          ? ' Ringed points mark years with under 70 % valid pixels.'
          : o.lowQualityMode === 'hide'
            ? ' Years with under 70 % valid pixels are hidden.'
            : '') +
        hidden
      );
    },

    summary: (o) =>
      trendsSummary({
        index: o.index,
        points: trendSeries(controller.state).filter((p) => !o.hidden.has(p.zoneId)),
        band: [],
        selectedYear: o.selectedYear,
        selectedZoneId: o.emphasis,
        width: 360,
      }),

    emptyMessage: () =>
      controller.state.seriesStatus === 'loading'
        ? 'Loading the series…'
        : 'No zone data to plot. Check the zone list and the legend.',
  };
}

/** Fig. 2: recovery against the reference forests. */
export function recoverySpec(controller: AppController): ChartSpec {
  return {
    id: 'recovery-forest',
    figureNumber: 'Fig. 2.',
    title: 'Recovery vs reference forest',
    valueLabel: () => 'ratio',

    series: (o) => ratioSeries(recoverySeries(controller.state), o),

    render: (o) => {
      const points = recoverySeries(controller.state).filter((p) => !o.hidden.has(p.zoneId));
      const inWindow = (o.yearRange
        ? points.filter((p) => p.year >= o.yearRange![0] && p.year <= o.yearRange![1])
        : points
      ).map((p) => (o.lowQualityMode === 'hide' && p.lowQuality ? { ...p, ratio: null } : p));
      if (inWindow.length === 0) return null;

      return recoveryChart({
        points: inWindow,
        selectedYear: o.selectedYear,
        selectedZoneId: o.emphasis,
        width: o.width,
        ringLowQuality: o.lowQualityMode === 'ring',
      });
    },

    caption: (o) => {
      const range = o.yearRange ? `, ${o.yearRange[0]}–${o.yearRange[1]}` : '';
      return (
        `Recovery ratio per mined zone: ${o.index} zone mean divided by the mean of the ` +
        `reference forests in the same year${range}. Dashed line at 1.0: reference level.`
      );
    },

    summary: (o) =>
      recoverySummary({
        points: recoverySeries(controller.state).filter((p) => !o.hidden.has(p.zoneId)),
        selectedYear: o.selectedYear,
        selectedZoneId: o.emphasis,
        width: 360,
      }),

    emptyMessage: () =>
      'The recovery ratio needs at least one mined zone and one reference forest.',
  };
}

/** Fig. 3: recovery against each zone's own pre-mining baseline. */
export function baselineSpec(controller: AppController): ChartSpec {
  return {
    id: 'recovery-baseline',
    figureNumber: 'Fig. 3.',
    title: 'Recovery vs own baseline',
    valueLabel: () => 'ratio',

    series: (o) => ratioSeries(baselineSeries(controller.state), o),

    render: (o) => {
      const points = baselineSeries(controller.state).filter((p) => !o.hidden.has(p.zoneId));
      const inWindow = (o.yearRange
        ? points.filter((p) => p.year >= o.yearRange![0] && p.year <= o.yearRange![1])
        : points
      ).map((p) => (o.lowQualityMode === 'hide' && p.lowQuality ? { ...p, ratio: null } : p));
      if (inWindow.length === 0) return null;

      return recoveryChart({
        points: inWindow,
        selectedYear: o.selectedYear,
        selectedZoneId: o.emphasis,
        width: o.width,
        yLabel: 'Baseline ratio (zone ÷ own pre-mining mean)',
        referenceLabel: 'pre-mining level',
        ringLowQuality: o.lowQualityMode === 'ring',
      });
    },

    caption: (o) => {
      const years = controller.state.meta?.baseline?.years;
      const window = years ? `${years[0]}–${years[1]}` : 'the pre-mining window';
      const range = o.yearRange ? `, shown ${o.yearRange[0]}–${o.yearRange[1]}` : '';
      return (
        `Baseline ratio per mined zone: ${o.index} divided by that zone's own mean over ` +
        `good-quality years in ${window}${range}. Fig. 2 asks whether a zone matches natural ` +
        'forest; this asks whether it has returned to what it was. ' +
        `Classes: ${recoveryClassLegend()}. ${RECOVERY_CLASS_NOTE}`
      );
    },

    summary: (o) => {
      const points = baselineSeries(controller.state).filter((p) => !o.hidden.has(p.zoneId));
      const latest = minedZones(controller.state)
        .map((zone) => {
          const last = [...points].reverse().find((p) => p.zoneId === zone.id && p.ratio !== null);
          return last ? `${zone.name}: ${last.ratio?.toFixed(2)} of baseline in ${last.year}` : null;
        })
        .filter(Boolean);
      return `Recovery against each zone's own pre-mining baseline. ${latest.join('. ')}.`;
    },

    emptyMessage: () => 'No mined zone has a usable pre-mining baseline yet.',
  };
}

/** Valid-pixel share, shown in the tooltip for the trends chart. */
export function validShareText(fraction: number | null): string {
  return formatFraction(fraction);
}
