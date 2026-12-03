import { describe, expect, it } from 'vitest';
import { MockIndexService } from '../MockIndexService';
import { IndexServiceError } from '../IndexService';
import { INDEX_DOMAIN } from '../../config/palette';
import { YEARS } from '../../config/app';
import { availableZoneIds } from '../../config/zones';

const service = new MockIndexService({ latencyScale: 0 });

describe('MockIndexService', () => {
  it('reports itself as sample data', () => {
    expect(service.isSample).toBe(true);
  });

  it('returns meta matching the contract', async () => {
    const meta = await service.getMeta();
    expect(meta.years[0]).toBe(YEARS[0]);
    expect(meta.years.at(-1)).toBe(YEARS.at(-1));
    expect(meta.composite).toBe('median');
    expect(meta.season).toEqual({ startMonth: 1, endMonth: 3 });
    expect(meta.palette.length).toBeGreaterThan(1);
    expect(meta.domain.NDVI).toEqual(INDEX_DOMAIN.NDVI);
    expect(meta.collection.every((id) => id.startsWith('LANDSAT/'))).toBe(true);
  });

  it('has no raster tiles', async () => {
    await expect(service.getTiles('NDVI', 2019)).resolves.toBeNull();
  });

  it('is deterministic: the same request yields identical rows', async () => {
    const a = await service.getStats('NDVI', 2019);
    const b = await new MockIndexService({ latencyScale: 0 }).getStats('NDVI', 2019);
    expect(a).toEqual(b);
  });

  it('only reports zones whose boundary is available', async () => {
    const { rows } = await service.getSeries('NDVI');
    const ids = [...new Set(rows.map((r) => r.zoneId))].sort();
    expect(ids).toEqual([...availableZoneIds()].sort());
  });

  it('covers every year in the series', async () => {
    const { rows } = await service.getSeries('SAVI');
    const years = [...new Set(rows.map((r) => r.year))];
    expect(years.length).toBe(YEARS.length);
    expect(rows.every((r) => r.index === 'SAVI')).toBe(true);
  });

  it('keeps means inside the index domain and nulls them together with sd', async () => {
    const { rows } = await service.getSeries('NDVI');
    const [min, max] = INDEX_DOMAIN.NDVI;
    for (const row of rows) {
      if (row.mean === null) {
        expect(row.sd).toBeNull();
        expect(row.validPixels).toBe(0);
      } else {
        expect(row.mean).toBeGreaterThanOrEqual(min);
        expect(row.mean).toBeLessThanOrEqual(max);
        expect(row.sd).not.toBeNull();
        expect(row.validPixels).toBeGreaterThan(0);
      }
      expect(row.validPixels).toBeLessThanOrEqual(row.totalPixels);
    }
  });

  it('includes some low-quality years below the 70% threshold', async () => {
    const { rows } = await service.getSeries('NDVI');
    const low = rows.filter((r) => r.validPixels / r.totalPixels < 0.7);
    expect(low.length).toBeGreaterThan(0);
  });

  it('shows mined zones dipping after mining starts and recovering afterwards', async () => {
    const { rows } = await service.getSeries('NDVI');
    const byYear = new Map(rows.filter((r) => r.zoneId === 'central_dune').map((r) => [r.year, r]));
    const before = byYear.get(2005)?.mean ?? 0;
    const during = byYear.get(2018)?.mean ?? 0;
    const after = byYear.get(2025)?.mean ?? 0;
    expect(before).toBeGreaterThan(0.5);
    expect(during).toBeLessThan(before);
    expect(after).toBeGreaterThan(during);
  });

  it('returns scenes within the season window with plausible sensors', async () => {
    const { scenes } = await service.getScenes(2019);
    expect(scenes.length).toBeGreaterThan(0);
    for (const scene of scenes) {
      const month = Number(scene.date.slice(5, 7));
      expect(month).toBeGreaterThanOrEqual(1);
      expect(month).toBeLessThanOrEqual(3);
      expect(scene.date.startsWith('2019')).toBe(true);
      expect(scene.sensor).toMatch(/^LANDSAT_[5789]$/);
      expect(scene.cloudPct).toBeGreaterThanOrEqual(0);
      expect(scene.cloudPct).toBeLessThanOrEqual(100);
    }
    expect([...scenes].sort((a, b) => a.date.localeCompare(b.date))).toEqual(scenes);
  });

  it('rejects an unknown index and an out-of-range year', async () => {
    await expect(service.getStats('EVI' as never, 2019)).rejects.toBeInstanceOf(IndexServiceError);
    await expect(service.getStats('NDVI', 1984)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
