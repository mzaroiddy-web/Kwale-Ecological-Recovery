import { afterEach, describe, expect, it, vi } from 'vitest';
import { StaticIndexService } from '../StaticIndexService';
import { IndexServiceError } from '../IndexService';

const META = {
  years: [2024, 2025, 2026],
  season: { startMonth: 1, endMonth: 3 },
  cloudRule: 'QA_PIXEL masking',
  composite: 'median of per-scene indices',
  collection: ['LANDSAT/LC09/C02/T1_L2'],
  palette: ['#8C510A', '#00441B'],
  domain: { NDVI: [-0.1, 0.9], SAVI: [-0.1, 1.0] },
  rehabYearInferred: { central_dune: 2021 },
  generatedAt: '2026-11-30T08:46:00+00:00',
  vectors: {
    urlTemplate: 'data/index_vectors/{index}/{year}.geojson',
    classes: { NDVI: [{ c: 0, min: -0.1, max: 0.04, color: '#8C510A' }], SAVI: [] },
    analysisScaleM: 30,
    contextScaleM: 60,
    available: ['NDVI:2026'],
    note: 'vector, not raster',
  },
};

const STATS = {
  rows: [
    { zoneId: 'central_dune', zoneType: 'mined', year: 2026, index: 'NDVI', mean: 0.482, sd: 0.11, validPixels: 1700, totalPixels: 1910, nScenes: 8 },
    { zoneId: 'central_dune', zoneType: 'mined', year: 2025, index: 'NDVI', mean: 0.261, sd: 0.09, validPixels: 1500, totalPixels: 1910, nScenes: 11 },
    { zoneId: 'central_dune', zoneType: 'mined', year: 2026, index: 'SAVI', mean: 0.31, sd: 0.07, validPixels: 1700, totalPixels: 1910, nScenes: 8 },
    { zoneId: 'buda_forest', zoneType: 'reference', year: 2026, index: 'NDVI', mean: null, sd: null, validPixels: 0, totalPixels: 4000, nScenes: 8 },
  ],
};

const SCENES = {
  '2026': [{ id: 'LC09_166062_20260118', date: '2026-01-18', cloudPct: 7.4, sensor: 'LANDSAT_9' }],
};

const SURFACE = {
  type: 'FeatureCollection',
  index: 'NDVI',
  year: 2026,
  features: [
    { type: 'Feature', properties: { c: 3, r: 30 }, geometry: { type: 'Polygon', coordinates: [[[39.4, -4.4], [39.41, -4.4], [39.41, -4.41], [39.4, -4.4]]] } },
  ],
};

function routes(overrides: Record<string, () => Response> = {}) {
  return vi.fn(async (url: string) => {
    const key = Object.keys(overrides).find((k) => String(url).includes(k));
    if (key) return overrides[key]();
    if (String(url).includes('meta.json')) return json(META);
    if (String(url).includes('stats.json')) return json(STATS);
    if (String(url).includes('scenes.json')) return json(SCENES);
    if (String(url).includes('index_vectors/NDVI/2026')) return json(SURFACE);
    return new Response('not found', { status: 404 });
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('StaticIndexService', () => {
  it('is not sample data and names Earth Engine as the source', () => {
    expect(new StaticIndexService().isSample).toBe(false);
    expect(new StaticIndexService().sourceLabel).toMatch(/Earth Engine/);
  });

  it('reads meta.json, including the engine-only fields', async () => {
    vi.stubGlobal('fetch', routes());
    const meta = await new StaticIndexService().getMeta();
    expect(meta.years).toEqual([2024, 2025, 2026]);
    expect(meta.rehabYearInferred).toEqual({ central_dune: 2021 });
    expect(meta.generatedAt).toBe('2026-11-30T08:46:00+00:00');
    expect(meta.vectors?.analysisScaleM).toBe(30);
  });

  it('filters stats by index and year', async () => {
    vi.stubGlobal('fetch', routes());
    const service = new StaticIndexService();
    const { rows } = await service.getStats('NDVI', 2026);
    expect(rows.map((r) => r.zoneId).sort()).toEqual(['buda_forest', 'central_dune']);
    expect(rows.every((r) => r.year === 2026 && r.index === 'NDVI')).toBe(true);
  });

  it('keeps null means null rather than coercing them to zero', async () => {
    vi.stubGlobal('fetch', routes());
    const { rows } = await new StaticIndexService().getStats('NDVI', 2026);
    const forest = rows.find((r) => r.zoneId === 'buda_forest');
    expect(forest?.mean).toBeNull();
    expect(forest?.sd).toBeNull();
    expect(forest?.validPixels).toBe(0);
  });

  it('returns the whole series for an index', async () => {
    vi.stubGlobal('fetch', routes());
    const { rows } = await new StaticIndexService().getSeries('NDVI');
    expect(rows.length).toBe(3);
    expect(rows.every((r) => r.index === 'NDVI')).toBe(true);
  });

  it('returns scenes for a year, and an empty list for a year with none', async () => {
    vi.stubGlobal('fetch', routes());
    const service = new StaticIndexService();
    expect((await service.getScenes(2026)).scenes.length).toBe(1);
    expect((await service.getScenes(2024)).scenes).toEqual([]);
  });

  it('fetches each file once and caches it', async () => {
    const fetchImpl = routes();
    vi.stubGlobal('fetch', fetchImpl);
    const service = new StaticIndexService();
    await service.getStats('NDVI', 2026);
    await service.getStats('SAVI', 2026);
    await service.getSeries('NDVI');
    // meta is not needed for stats, so stats.json is the only file fetched.
    expect(fetchImpl.mock.calls.filter((c) => String(c[0]).includes('stats.json')).length).toBe(1);
  });

  it('has no tile layer: the index is served as vectors', async () => {
    vi.stubGlobal('fetch', routes());
    await expect(new StaticIndexService().getTiles()).resolves.toBeNull();
  });

  it('loads the vector surface for a year the engine wrote', async () => {
    vi.stubGlobal('fetch', routes());
    const surface = await new StaticIndexService().getSurface('NDVI', 2026);
    expect(surface).not.toBeNull();
    expect(surface?.featureCount).toBe(1);
    expect(surface?.classes[0].color).toBe('#8C510A');
  });

  it('returns null for a year meta does not list, without a request', async () => {
    const fetchImpl = routes();
    vi.stubGlobal('fetch', fetchImpl);
    await expect(new StaticIndexService().getSurface('NDVI', 2024)).resolves.toBeNull();
    expect(fetchImpl.mock.calls.some((c) => String(c[0]).includes('index_vectors'))).toBe(false);
  });

  it('treats a 404 surface as unavailable, not an error', async () => {
    const fetchImpl = routes({
      'index_vectors': () => new Response('nope', { status: 404 }),
    });
    vi.stubGlobal('fetch', fetchImpl);
    await expect(new StaticIndexService().getSurface('NDVI', 2026)).resolves.toBeNull();
  });

  it('treats an empty feature list as no surface', async () => {
    vi.stubGlobal('fetch', routes({
      'index_vectors': () => json({ type: 'FeatureCollection', features: [] }),
    }));
    await expect(new StaticIndexService().getSurface('NDVI', 2026)).resolves.toBeNull();
  });

  it('explains a missing meta.json instead of failing opaquely', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 404 })));
    await expect(new StaticIndexService().getMeta()).rejects.toMatchObject({
      code: 'STATIC_NOT_FOUND',
    });
    await expect(new StaticIndexService().getMeta()).rejects.toThrow(/Update indices/);
  });

  it('surfaces a network failure as a service error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    await expect(new StaticIndexService().getSeries('NDVI')).rejects.toBeInstanceOf(
      IndexServiceError,
    );
  });

  it('reports malformed JSON rather than throwing a parse error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response('{not json', { status: 200, headers: { 'content-type': 'application/json' } }),
    ));
    await expect(new StaticIndexService().getMeta()).rejects.toMatchObject({
      code: 'STATIC_PARSE_ERROR',
    });
  });

  it('does not cache a failed fetch, so a later call can succeed', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (fail) {
        fail = false;
        return new Response('err', { status: 500 });
      }
      return String(url).includes('meta.json') ? json(META) : json(STATS);
    }));
    const service = new StaticIndexService();
    await expect(service.getMeta()).rejects.toBeInstanceOf(IndexServiceError);
    await expect(service.getMeta()).resolves.toMatchObject({ years: [2024, 2025, 2026] });
  });
});
