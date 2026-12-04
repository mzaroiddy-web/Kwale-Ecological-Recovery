/**
 * "Change between two years": the before/after report model.
 *
 * Deliberately thinner than the status snapshot. It answers one question per
 * zone — what moved between year A and year B — and leaves interpretation to
 * the status report, which has the phase, the trend and the classes.
 */

import { LOW_QUALITY_THRESHOLD } from '../config/app';
import type { IndexName, MetaResponse, StatRow } from '../services/IndexService';
import type { SnapshotZone, ZoneType } from './snapshot';

export interface ChangeRow {
  zoneId: string;
  zoneName: string;
  zoneType: ZoneType;
  color: string;

  fromMean: number | null;
  toMean: number | null;
  /** Absolute difference, to minus from. */
  change: number | null;
  /** Relative change, as a fraction of the earlier value. */
  relativeChange: number | null;

  fromLowQuality: boolean;
  toLowQuality: boolean;

  fromForestRatio: number | null;
  toForestRatio: number | null;
  /** Change in the forest ratio, which removes the shared year effect. */
  forestRatioChange: number | null;
}

export interface ChangeReport {
  index: IndexName;
  fromYear: number;
  toYear: number;
  rows: ChangeRow[];
  /** Rows for both years only, for the figures. */
  usedRows: StatRow[];
  anyLowQuality: boolean;
}

function lowQuality(row: StatRow | undefined, threshold: number): boolean {
  if (!row || row.totalPixels <= 0) return false;
  return row.validPixels / row.totalPixels < threshold;
}

function forestMeanFor(rows: StatRow[], year: number, referenceIds: Set<string>): number | null {
  const means = rows
    .filter((r) => r.year === year && referenceIds.has(r.zoneId) && r.mean !== null)
    .map((r) => r.mean as number);
  return means.length > 0 ? means.reduce((a, b) => a + b, 0) / means.length : null;
}

export interface ChangeInput {
  index: IndexName;
  fromYear: number;
  toYear: number;
  rows: StatRow[];
  zones: SnapshotZone[];
  meta?: MetaResponse | null;
}

export function buildChangeReport(input: ChangeInput): ChangeReport {
  const { index, fromYear, toYear, zones } = input;
  const threshold = input.meta?.lowQualityThreshold ?? LOW_QUALITY_THRESHOLD;
  const rows = input.rows.filter((r) => r.index === index);
  const usedRows = rows.filter((r) => r.year === fromYear || r.year === toYear);

  const referenceIds = new Set(zones.filter((z) => z.type === 'reference').map((z) => z.id));
  const forestFrom = forestMeanFor(rows, fromYear, referenceIds);
  const forestTo = forestMeanFor(rows, toYear, referenceIds);

  const changeRows: ChangeRow[] = zones.map((zone) => {
    const from = rows.find((r) => r.zoneId === zone.id && r.year === fromYear);
    const to = rows.find((r) => r.zoneId === zone.id && r.year === toYear);

    const fromMean = from?.mean ?? null;
    const toMean = to?.mean ?? null;
    const change = fromMean !== null && toMean !== null ? toMean - fromMean : null;

    const fromForestRatio =
      fromMean !== null && forestFrom !== null && forestFrom > 0 ? fromMean / forestFrom : null;
    const toForestRatio =
      toMean !== null && forestTo !== null && forestTo > 0 ? toMean / forestTo : null;

    return {
      zoneId: zone.id,
      zoneName: zone.name,
      zoneType: zone.type,
      color: zone.color,
      fromMean,
      toMean,
      change,
      relativeChange:
        change !== null && fromMean !== null && fromMean !== 0 ? change / fromMean : null,
      fromLowQuality: lowQuality(from, threshold),
      toLowQuality: lowQuality(to, threshold),
      fromForestRatio,
      toForestRatio,
      forestRatioChange:
        fromForestRatio !== null && toForestRatio !== null
          ? toForestRatio - fromForestRatio
          : null,
    };
  });

  return {
    index,
    fromYear,
    toYear,
    rows: changeRows,
    usedRows,
    anyLowQuality: changeRows.some((r) => r.fromLowQuality || r.toLowQuality),
  };
}
