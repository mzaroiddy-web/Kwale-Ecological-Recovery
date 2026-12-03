import { describe, expect, it } from 'vitest';
import {
  buildStatusSnapshot,
  latestGoodYear,
  nearestGoodYear,
  type SnapshotZone,
} from '../snapshot';
import type { MetaResponse, StatRow } from '../../services/IndexService';

const ZONES: SnapshotZone[] = [
  { id: 'central_dune', name: 'Central Dune', type: 'mined', color: '#D55E00', areaHa: 171.9 },
  { id: 'buda_forest', name: 'Buda Forest', type: 'reference', color: '#0072B2', areaHa: 745.7 },
];

function row(
  zoneId: string,
  year: number,
  mean: number | null,
  over: Partial<StatRow> = {},
): StatRow {
  return {
    zoneId,
    year,
    index: 'NDVI',
    mean,
    sd: mean === null ? null : 0.08,
    validPixels: 1000,
    totalPixels: 1000,
    ...over,
  };
}

const META: MetaResponse = {
  years: [2018, 2019, 2020, 2021, 2022, 2023, 2024],
  season: { startMonth: 1, endMonth: 3 },
  cloudRule: 'test',
  composite: 'median',
  collection: [],
  palette: [],
  domain: { NDVI: [-0.1, 0.9], SAVI: [-0.1, 1] },
  rehabYearInferred: { central_dune: 2020 },
  baseline: {
    years: [2018, 2019],
    note: 'test baseline',
    means: { central_dune: { NDVI: 0.5 } },
  },
};

/**
 * Central Dune climbs steadily; the years after 2022 climb much faster, so any
 * leak of later data moves the 2022 numbers noticeably.
 */
const ROWS: StatRow[] = [
  row('central_dune', 2018, 0.5),
  row('central_dune', 2019, 0.5),
  row('central_dune', 2020, 0.2),
  row('central_dune', 2021, 0.25),
  row('central_dune', 2022, 0.3),
  row('central_dune', 2023, 0.6),
  row('central_dune', 2024, 0.9),
  row('buda_forest', 2018, 0.8),
  row('buda_forest', 2019, 0.8),
  row('buda_forest', 2020, 0.8),
  row('buda_forest', 2021, 0.8),
  row('buda_forest', 2022, 0.75),
  row('buda_forest', 2023, 0.8),
  row('buda_forest', 2024, 0.8),
];

function snapshot(statusYear: number, rows: StatRow[] = ROWS) {
  return buildStatusSnapshot({ index: 'NDVI', statusYear, rows, zones: ZONES, meta: META });
}

describe('the status-year cut', () => {
  it('keeps no row after the status year', () => {
    const snap = snapshot(2022);
    expect(Math.max(...snap.rowsUpTo.map((r) => r.year))).toBe(2022);
    expect(snap.rowsUpTo.some((r) => r.year > 2022)).toBe(false);
    expect(snap.years).toEqual([2018, 2019, 2020, 2021, 2022]);
  });

  it('produces identical output whether or not later years exist', () => {
    // The fixture's later years rise steeply; if any statistic saw them, the
    // 2022 snapshot would differ.
    const truncated = ROWS.filter((r) => r.year <= 2022);
    expect(snapshot(2022, truncated)).toEqual(snapshot(2022, ROWS));
  });

  it('reports the status-year mean, not a later one', () => {
    const zone = snapshot(2022).zones[0];
    expect(zone.mean).toBe(0.3);
  });

  it('computes the trend only from years up to the status year', () => {
    // 2020-2022: 0.20, 0.25, 0.30 -> +0.05/yr. Including 2023-24 would be far steeper.
    const zone = snapshot(2022).zones[0];
    expect(zone.slope).toBeCloseTo(0.05, 10);
    expect(zone.trendYears).toBe(3);

    const later = snapshot(2024).zones[0];
    expect(later.slope).toBeGreaterThan(0.1);
  });

  it('bases the forest ratio on the status year alone', () => {
    // 2022: zone 0.30, forest 0.75 -> 0.4
    expect(snapshot(2022).zones[0].forestRatio).toBeCloseTo(0.4, 10);
    // 2021 used 0.80 as the forest level, so the ratio differs.
    expect(snapshot(2021).zones[0].forestRatio).toBeCloseTo(0.3125, 10);
  });

  it('measures change against the previous year as known then', () => {
    const zone = snapshot(2022).zones[0];
    expect(zone.previousGoodYear).toBe(2021);
    expect(zone.changeSincePrevious).toBeCloseTo(0.05, 10);
  });

  it('ignores a rehabilitation year the engine only detected later', () => {
    const meta = { ...META, rehabYearInferred: { central_dune: 2023 } };
    const snap = buildStatusSnapshot({
      index: 'NDVI',
      statusYear: 2022,
      rows: ROWS,
      zones: ZONES,
      meta,
    });
    // In 2022 that detection had not happened, so no rehab year is claimed.
    expect(snap.zones[0].rehabYear).toBeNull();
    expect(snap.zones[0].phase).toBe('disturbed');
  });
});

describe('phases', () => {
  it('calls reference forests Reference', () => {
    const forest = snapshot(2022).zones[1];
    expect(forest.phase).toBe('reference');
    expect(forest.phaseLabel).toBe('Reference');
    expect(forest.recoveryClass).toBeNull();
  });

  it('calls a year inside the baseline window the baseline period', () => {
    expect(snapshot(2018).zones[0].phaseLabel).toBe('Pre-mining baseline period');
  });

  it('counts rehabilitation years from the start year as year 1', () => {
    expect(snapshot(2020).zones[0].phaseLabel).toBe('Rehabilitation: year 1');
    expect(snapshot(2022).zones[0].phaseLabel).toBe('Rehabilitation: year 3');
    expect(snapshot(2022).zones[0].rehabYearNumber).toBe(3);
  });

  it('says so when no rehabilitation has been detected', () => {
    const meta = { ...META, rehabYearInferred: { central_dune: null } };
    const snap = buildStatusSnapshot({
      index: 'NDVI',
      statusYear: 2022,
      rows: ROWS,
      zones: ZONES,
      meta,
    });
    expect(snap.zones[0].phaseLabel).toBe('Rehabilitation not yet detected');
  });
});

describe('ratios and classes', () => {
  it('divides by the zone own baseline mean', () => {
    // 0.30 / 0.50
    expect(snapshot(2022).zones[0].baselineRatio).toBeCloseTo(0.6, 10);
  });

  it('classifies the baseline ratio', () => {
    expect(snapshot(2022).zones[0].recoveryClass?.label).toBe('Partial');
    expect(snapshot(2020).zones[0].recoveryClass?.label).toBe('Early'); // 0.2/0.5 = 0.4
    expect(snapshot(2024).zones[0].recoveryClass?.label).toBe('At or above baseline'); // 1.8
  });

  it('has no ratio when the baseline mean is missing', () => {
    const meta = { ...META, baseline: { years: [2018, 2019], note: '', means: {} } };
    const snap = buildStatusSnapshot({
      index: 'NDVI',
      statusYear: 2022,
      rows: ROWS,
      zones: ZONES,
      meta,
    });
    expect(snap.zones[0].baselineRatio).toBeNull();
    expect(snap.zones[0].recoveryClass).toBeNull();
  });
});

describe('data quality', () => {
  const thin = ROWS.map((r) =>
    r.year === 2022 && r.zoneId === 'central_dune' ? { ...r, validPixels: 400 } : r,
  );

  it('flags a low-quality status year and suggests the nearest good one', () => {
    const snap = buildStatusSnapshot({
      index: 'NDVI',
      statusYear: 2022,
      rows: thin,
      zones: ZONES,
      meta: META,
    });
    expect(snap.statusYearIsLowQuality).toBe(true);
    expect(snap.nearestGoodYear).toBe(2021);
  });

  it('does not flag a clean year, and suggests nothing', () => {
    const snap = snapshot(2021);
    expect(snap.statusYearIsLowQuality).toBe(false);
    expect(snap.nearestGoodYear).toBeNull();
  });

  it('excludes low-quality years from the trend', () => {
    const snap = buildStatusSnapshot({
      index: 'NDVI',
      statusYear: 2022,
      rows: thin,
      zones: ZONES,
      meta: META,
    });
    // 2022 is thin, so only 2020 and 2021 feed the trend.
    expect(snap.zones[0].trendYears).toBe(2);
  });

  it('handles a zone with no row in the status year', () => {
    const missing = ROWS.filter((r) => !(r.zoneId === 'central_dune' && r.year === 2022));
    const snap = buildStatusSnapshot({
      index: 'NDVI',
      statusYear: 2022,
      rows: missing,
      zones: ZONES,
      meta: META,
    });
    expect(snap.zones[0].mean).toBeNull();
    expect(snap.zones[0].baselineRatio).toBeNull();
  });
});

describe('year helpers', () => {
  it('finds the latest fully good year', () => {
    expect(latestGoodYear(ROWS, 'NDVI')).toBe(2024);
  });

  it('prefers the earlier year when two are equally near', () => {
    const thin = ROWS.map((r) => (r.year === 2022 ? { ...r, validPixels: 100 } : r));
    expect(nearestGoodYear(thin, 'NDVI', 2022)).toBe(2021);
  });

  it('returns null when nothing is good', () => {
    const allThin = ROWS.map((r) => ({ ...r, validPixels: 10 }));
    expect(nearestGoodYear(allThin, 'NDVI', 2022)).toBeNull();
  });
});
