/**
 * Derived views of the state. Pure functions, so the components stay thin and
 * every panel reads the same numbers.
 */
import { fitLinearSlope, projectZoneSeries, type ForecastResult, } from '../services/forecast';
import { LOW_QUALITY_THRESHOLD, MINING_START_YEAR } from '../config/app';
import { ZONES, type ZoneConfig, type ZoneType } from '../config/zones';
import type { StatRow } from '../services/IndexService';
import { recoveryRatio } from '../utils/recovery';
import { sensSlope } from '../utils/sens';
import { validFraction } from '../utils/format';
import type { AppState, ZoneFeatureInfo } from './appState';

/** A zone as the UI needs it: registry entry plus whatever the GeoJSON says. */
export interface ZoneView {
  id: string;
  name: string;
  type: ZoneType;
  color: string;
  /** Declared available AND actually present in zones.geojson. */
  drawn: boolean;
  /** Declared available in the registry. */
  declaredAvailable: boolean;
  /** Listed but without a boundary yet. */
  pending: boolean;
  areaHa: number | null;
  /** Documented rehabilitation year from zones.geojson, when there is one. */
  rehabYear: number | null;
  /** Year the engine inferred from the imagery (meta.rehabYearInferred). */
  rehabYearInferred: number | null;
  /** The year actually used, and where it came from. */
  rehabYearUsed: number | null;
  rehabYearSource: 'recorded' | 'inferred' | 'undetected' | 'assumed';
}

export function zoneViews(state: AppState): ZoneView[] {
  const byId = new Map(state.zoneFeatures.map((f) => [f.zoneId, f]));
  const inferred = state.meta?.rehabYearInferred ?? {};
  return ZONES.map((config) =>
    buildZoneView(config, byId.get(config.id), inferred[config.id] ?? null, inferred),
  );
}

function buildZoneView(
  config: ZoneConfig,
  feature: ZoneFeatureInfo | undefined,
  inferredYear: number | null,
  inferredLookup: Record<string, number | null> = {},
): ZoneView {
  const present = Boolean(feature);
  const drawn = config.available && present;
  const recorded = feature?.rehabYear ?? config.rehabYear;
  const inferred = inferredYear;

  // A documented year always wins; otherwise use the engine's inference, and
  // fall back to the assumed mining start only when neither exists.
  const used = recorded ?? inferred ?? (config.type === 'mined' ? MINING_START_YEAR : null);

  // "undetected" is distinct from "assumed": the engine looked and found no
  // sustained recovery, which is a result, not a missing value.
  const engineLooked = Object.prototype.hasOwnProperty.call(
    inferredLookup,
    config.id,
  );
  const source: ZoneView['rehabYearSource'] =
    recorded !== null && recorded !== undefined
      ? 'recorded'
      : inferred !== null
        ? 'inferred'
        : engineLooked
          ? 'undetected'
          : 'assumed';

  return {
    id: config.id,
    name: feature?.name ?? config.name,
    type: feature?.type ?? config.type,
    color: config.color,
    drawn,
    declaredAvailable: config.available,
    pending: !drawn,
    areaHa: feature?.areaHa ?? config.nominalAreaHa,
    rehabYear: recorded ?? null,
    rehabYearInferred: inferred,
    rehabYearUsed: used,
    rehabYearSource: source,
  };
}

/** Zones that are drawn on the map and charted. */
export function drawnZones(state: AppState): ZoneView[] {
  return zoneViews(state).filter((z) => z.drawn);
}

export function drawnZoneIds(state: AppState): string[] {
  return drawnZones(state).map((z) => z.id);
}

export function referenceZones(state: AppState): ZoneView[] {
  return drawnZones(state).filter((z) => z.type === 'reference');
}

export function minedZones(state: AppState): ZoneView[] {
  return drawnZones(state).filter((z) => z.type === 'mined');
}

export function zoneView(state: AppState, zoneId: string | null): ZoneView | null {
  if (!zoneId) return null;
  return zoneViews(state).find((z) => z.id === zoneId) ?? null;
}

/** Rows restricted to zones that are actually drawn. */
export function chartableRows(state: AppState, rows: StatRow[] = state.seriesRows): StatRow[] {
  const ids = new Set(drawnZoneIds(state));
  return rows.filter((row) => ids.has(row.zoneId));
}

export function statRow(rows: StatRow[], zoneId: string, year?: number): StatRow | null {
  return (
    rows.find((row) => row.zoneId === zoneId && (year === undefined || row.year === year)) ?? null
  );
}

/** True when the valid-pixel share falls below the quality threshold. */
export function isLowQuality(row: StatRow | null | undefined): boolean {
  if (!row) return false;
  const fraction = validFraction(row.validPixels, row.totalPixels);
  return fraction !== null && fraction < LOW_QUALITY_THRESHOLD;
}

export function lowQualityYears(state: AppState): number[] {
  const years = new Set<number>();
  for (const row of chartableRows(state)) {
    if (isLowQuality(row)) years.add(row.year);
  }
  return [...years].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Figure 1: mean per zone over time
// ---------------------------------------------------------------------------

export interface SeriesPoint {
  zoneId: string;
  zoneName: string;
  type: ZoneType;
  color: string;
  year: number;
  mean: number | null;
  sd: number | null;
  lowQuality: boolean;
}

export function trendSeries(state: AppState): SeriesPoint[] {
  const zones = new Map(drawnZones(state).map((z) => [z.id, z]));
  return chartableRows(state)
    .map((row) => {
      const zone = zones.get(row.zoneId);
      if (!zone) return null;
      return {
        zoneId: row.zoneId,
        zoneName: zone.name,
        type: zone.type,
        color: zone.color,
        year: row.year,
        mean: row.mean,
        sd: row.sd,
        lowQuality: isLowQuality(row),
      } satisfies SeriesPoint;
    })
    .filter((p): p is SeriesPoint => p !== null)
    .sort((a, b) => a.zoneId.localeCompare(b.zoneId) || a.year - b.year);
}

/** Per-year min/max/mean across the reference forests, for the shaded band. */
export interface ReferenceBandPoint {
  year: number;
  min: number;
  max: number;
  mean: number;
  n: number;
}

export function referenceBand(state: AppState): ReferenceBandPoint[] {
  const refIds = new Set(referenceZones(state).map((z) => z.id));
  if (refIds.size === 0) return [];

  const byYear = new Map<number, number[]>();
  for (const row of chartableRows(state)) {
    if (!refIds.has(row.zoneId) || row.mean === null) continue;
    const list = byYear.get(row.year) ?? [];
    list.push(row.mean);
    byYear.set(row.year, list);
  }

  return [...byYear.entries()]
    .map(([year, values]) => ({
      year,
      min: Math.min(...values),
      max: Math.max(...values),
      mean: values.reduce((sum, v) => sum + v, 0) / values.length,
      n: values.length,
    }))
    .sort((a, b) => a.year - b.year);
}

/** Reference means for one year, used by the recovery ratio. */
export function referenceMeansForYear(state: AppState, year: number): Array<number | null> {
  const refIds = new Set(referenceZones(state).map((z) => z.id));
  return chartableRows(state)
    .filter((row) => refIds.has(row.zoneId) && row.year === year)
    .map((row) => row.mean);
}

// ---------------------------------------------------------------------------
// Figure 2: recovery ratio per mined zone over time
// ---------------------------------------------------------------------------

export interface RecoveryPoint {
  zoneId: string;
  zoneName: string;
  color: string;
  year: number;
  ratio: number | null;
  lowQuality: boolean;
}

export function recoverySeries(state: AppState): RecoveryPoint[] {
  const mined = minedZones(state);
  if (mined.length === 0 || referenceZones(state).length === 0) return [];

  const rows = chartableRows(state);
  const refMeansByYear = new Map<number, Array<number | null>>();
  for (const year of state.years) {
    refMeansByYear.set(year, referenceMeansForYear(state, year));
  }

  const points: RecoveryPoint[] = [];
  for (const zone of mined) {
    for (const row of rows.filter((r) => r.zoneId === zone.id)) {
      points.push({
        zoneId: zone.id,
        zoneName: zone.name,
        color: zone.color,
        year: row.year,
        ratio: recoveryRatio(row.mean, refMeansByYear.get(row.year) ?? []),
        lowQuality: isLowQuality(row),
      });
    }
  }
  return points.sort((a, b) => a.zoneId.localeCompare(b.zoneId) || a.year - b.year);
}

/**
 * Fig. 3: each mined zone against its own pre-mining mean.
 *
 * The reference forests are closed-canopy and the dune blocks never were, so
 * the forest ratio cannot reach 1.0 however well rehabilitation goes. This
 * denominator is the zone itself before it was mined.
 */
export function baselineSeries(state: AppState): RecoveryPoint[] {
  const means = state.meta?.baseline?.means ?? {};
  const index = state.index;
  const rows = chartableRows(state);

  const points: RecoveryPoint[] = [];
  for (const zone of minedZones(state)) {
    const denominator = means[zone.id]?.[index];
    if (!denominator || denominator <= 0) continue;
    for (const row of rows.filter((r) => r.zoneId === zone.id)) {
      points.push({
        zoneId: zone.id,
        zoneName: zone.name,
        color: zone.color,
        year: row.year,
        ratio: row.mean === null ? null : row.mean / denominator,
        lowQuality: isLowQuality(row),
      });
    }
  }
  return points.sort((a, b) => a.zoneId.localeCompare(b.zoneId) || a.year - b.year);
}

/** Both ratios for one zone in one year, for the comparison table. */
export function ratiosForYear(
  state: AppState,
  zoneId: string,
  year: number,
): { reference: number | null; baseline: number | null } {
  const reference =
    recoverySeries(state).find((p) => p.zoneId === zoneId && p.year === year)?.ratio ?? null;
  const baseline =
    baselineSeries(state).find((p) => p.zoneId === zoneId && p.year === year)?.ratio ?? null;
  return { reference, baseline };
}

/** Sen's slope per mined zone since its rehabilitation year. */
export interface SlopeRow {
  zoneId: string;
  zoneName: string;
  color: string;
  /** Year the trend is computed from. */
  sinceYear: number;
  /** Where that year came from: zones.geojson, the engine, or the fallback. */
  sinceSource: ZoneView['rehabYearSource'];
  slope: number | null;
  n: number;
}

export function slopeTable(state: AppState): SlopeRow[] {
  const rows = chartableRows(state);
  return minedZones(state).map((zone) => {
    const sinceYear = zone.rehabYearUsed ?? MINING_START_YEAR;
    const zoneRows = rows
      .filter((row) => row.zoneId === zone.id && row.year >= sinceYear)
      .sort((a, b) => a.year - b.year);
    const usable = zoneRows.filter((row) => row.mean !== null);
    return {
      zoneId: zone.id,
      zoneName: zone.name,
      color: zone.color,
      sinceYear,
      sinceSource: zone.rehabYearSource,
      slope: sensSlope(
        zoneRows.map((row) => row.year),
        zoneRows.map((row) => row.mean),
      ),
      n: usable.length,
    };
  });
}

// ---------------------------------------------------------------------------
// Data tab
// ---------------------------------------------------------------------------

export interface DataTableRow {
  zoneId: string;
  zoneName: string;
  type: ZoneType;
  color: string;
  year: number;
  index: string;
  mean: number | null;
  sd: number | null;
  validPixels: number;
  totalPixels: number;
  validFraction: number | null;
  scenesUsed: number | null;
  lowQuality: boolean;
}

export function dataTableRows(state: AppState): DataTableRow[] {
  const zones = new Map(drawnZones(state).map((z) => [z.id, z]));
  return chartableRows(state)
    .map((row) => {
      const zone = zones.get(row.zoneId);
      const scenes = state.scenes[row.year];
      return {
        zoneId: row.zoneId,
        zoneName: zone?.name ?? row.zoneId,
        type: zone?.type ?? 'mined',
        color: zone?.color ?? '#5F5F5A',
        year: row.year,
        index: row.index,
        mean: row.mean,
        sd: row.sd,
        validPixels: row.validPixels,
        totalPixels: row.totalPixels,
        validFraction: validFraction(row.validPixels, row.totalPixels),
        scenesUsed: scenes ? scenes.length : null,
        lowQuality: isLowQuality(row),
      } satisfies DataTableRow;
    })
    .sort((a, b) => a.zoneName.localeCompare(b.zoneName) || a.year - b.year);
}

/** Any request still in flight? Drives the global loading indicator. */
export function isBusy(state: AppState): boolean {
  return (
    state.metaStatus === 'loading' ||
    state.geoStatus === 'loading' ||
    state.statsStatus === 'loading' ||
    state.seriesStatus === 'loading' ||
    state.compareStatsStatus === 'loading' ||
    state.tilePrimary.status === 'loading' ||
    state.tileCompare.status === 'loading'
  );
}

/** First blocking error message, if any. */
export function firstError(state: AppState): string | null {
  return state.geoError ?? state.metaError ?? state.statsError ?? state.seriesError ?? null;
}
// ---------------------------------------------------------------------------
// Forecast tab (2027–2035)
// ---------------------------------------------------------------------------

/** Kwale CHIRPS v2.0 seasonal rainfall anomalies (%) for climate sensitivity calibration. */
const KWALE_CHIRPS_ANOMALY_PCT: Record<number, number> = {
  2013: -1.84, 2014: 5.99, 2015: 18.89, 2016: -19.82, 2017: -12.90,
  2018: 34.56, 2019: 29.95, 2020: 14.29, 2021: -23.50, 2022: -29.49,
  2023: 25.81, 2024: 12.90, 2025: -9.22, 2026: 2.30,
};

export interface ForecastOptions {
  horizonYear: number;
  /** '__REHAB_MEAN__' for the mined-zones cohort, or a specific ZoneView.id */
  focusZoneId: string;
  /** CHIRPS rainfall anomaly scenario in % (-30 to +35) */
  chirpsScenario: number;
}

export interface ForecastParityRow {
  zoneId: string;
  zoneName: string;
  color: string;
  isCohort: boolean;
  lastObserved: number | null;
  projectedHorizon: number | null;
  annualRate: number;
  parity90: string;
  parity100: string;
  status: 'on-track' | 'moderate' | 'needs-action';
  statusLabel: string;
}

export interface ForecastViewModel {
  index: AppState['index'];
  isLst: boolean;
  horizonYear: number;
  chirpsScenario: number;
  lastHistYear: number;
  benchmark: number;
  focusZoneId: string;
  focusZoneName: string;
  observed: { year: number; value: number | null }[];
  forecast: ForecastResult;
  lastObserved: number | null;
  projectedHorizon: number | null;
  availableZones: { id: string; name: string }[];
  parityRows: ForecastParityRow[];
}

function classifyParityStatus(
  p90: string,
): Pick<ForecastParityRow, 'status' | 'statusLabel'> {
  if (p90.startsWith('Achieved') || (Number(p90) && Number(p90) <= 2030)) {
    return { status: 'on-track', statusLabel: 'On Track' };
  }
  if (p90 === '> 2050' || (Number(p90) && Number(p90) > 2038)) {
    return { status: 'needs-action', statusLabel: 'Infill / Intervention Needed' };
  }
  return { status: 'moderate', statusLabel: 'Monitoring' };
}

export function forecastViewModel(
  state: AppState,
  opts: ForecastOptions,
): ForecastViewModel | null {
  const rows = chartableRows(state);
  const mined = minedZones(state);
  const histYears = [...state.years].sort((a, b) => a - b);
  if (histYears.length === 0 || mined.length === 0) return null;

  const lastHistYear = histYears[histYears.length - 1];
  const isLst = String(state.index).toUpperCase() === 'LST';

  // 1. Reference forest benchmark across all available epochs
  const refBand = referenceBand(state);
  const benchmark =
    refBand.length > 0
      ? refBand.reduce((sum, p) => sum + p.mean, 0) / refBand.length
      : isLst
        ? 31.49
        : String(state.index).toUpperCase() === 'SAVI'
          ? 0.539
          : 0.833;

  // 2. Calibrate CHIRPS rainfall sensitivity (beta) against current index series
  const chirpsPts: [number, number][] = [];
  for (const row of rows) {
    const anom = KWALE_CHIRPS_ANOMALY_PCT[row.year];
    if (anom !== undefined && row.mean !== null) {
      chirpsPts.push([anom, row.mean]);
    }
  }
  const rawBeta = fitLinearSlope(chirpsPts).slope;
  const chirpsBeta = isLst
    ? Math.max(-0.04, Math.min(-0.005, rawBeta || -0.02))
    : Math.max(0.0005, Math.min(0.003, rawBeta || 0.0015));

  // 3. Mined-zones cohort mean per year
  const minedIds = new Set(mined.map((z) => z.id));
  const cohortHistVals = histYears.map((yr) => {
    const vals = rows
      .filter((r) => r.year === yr && minedIds.has(r.zoneId) && r.mean !== null)
      .map((r) => r.mean as number);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  });

  const cohortForecast = projectZoneSeries(
    histYears,
    cohortHistVals,
    benchmark,
    isLst,
    opts.horizonYear,
    opts.chirpsScenario,
    chirpsBeta,
  );

  // 4. Individual mined-zone projections
  const zoneProjections = mined.map((zone) => {
    const histVals = histYears.map(
      (yr) => rows.find((r) => r.zoneId === zone.id && r.year === yr)?.mean ?? null,
    );
    const proj = projectZoneSeries(
      histYears,
      histVals,
      benchmark,
      isLst,
      opts.horizonYear,
      opts.chirpsScenario,
      chirpsBeta,
    );
    return {
      zone,
      histVals,
      lastObserved: histVals[histVals.length - 1] ?? null,
      projectedHorizon: proj.points[proj.points.length - 1]?.value ?? null,
      proj,
    };
  });

  // 5. Resolve selected focus series
  const focusMatch =
    opts.focusZoneId === '__REHAB_MEAN__'
      ? null
      : zoneProjections.find((z) => z.zone.id === opts.focusZoneId) ?? null;

  const focusZoneId = focusMatch ? focusMatch.zone.id : '__REHAB_MEAN__';
  const focusZoneName = focusMatch ? focusMatch.zone.name : 'Rehabilitated Dunes Mean';
  const focusHistVals = focusMatch ? focusMatch.histVals : cohortHistVals;
  const focusForecast = focusMatch ? focusMatch.proj : cohortForecast;

  const parityRows: ForecastParityRow[] = [
    {
      zoneId: '__REHAB_MEAN__',
      zoneName: 'Rehabilitated Dunes Mean (Cohort)',
      color: '#1A664D',
      isCohort: true,
      lastObserved: cohortHistVals[cohortHistVals.length - 1] ?? null,
      projectedHorizon: cohortForecast.points[cohortForecast.points.length - 1]?.value ?? null,
      annualRate: cohortForecast.annualRate,
      parity90: cohortForecast.parity90,
      parity100: cohortForecast.parity100,
      ...classifyParityStatus(cohortForecast.parity90),
    },
    ...zoneProjections.map((z) => ({
      zoneId: z.zone.id,
      zoneName: z.zone.name,
      color: z.zone.color,
      isCohort: false,
      lastObserved: z.lastObserved,
      projectedHorizon: z.projectedHorizon,
      annualRate: z.proj.annualRate,
      parity90: z.proj.parity90,
      parity100: z.proj.parity100,
      ...classifyParityStatus(z.proj.parity90),
    })),
  ];

  return {
    index: state.index,
    isLst,
    horizonYear: opts.horizonYear,
    chirpsScenario: opts.chirpsScenario,
    lastHistYear,
    benchmark,
    focusZoneId,
    focusZoneName,
    observed: histYears.map((year, i) => ({ year, value: focusHistVals[i] })),
    forecast: focusForecast,
    lastObserved: focusHistVals[focusHistVals.length - 1] ?? null,
    projectedHorizon: focusForecast.points[focusForecast.points.length - 1]?.value ?? null,
    availableZones: mined.map((z) => ({ id: z.id, name: z.name })),
    parityRows,
  };
}
