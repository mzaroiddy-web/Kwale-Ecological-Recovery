import { describe, expect, it, vi } from 'vitest';
import { ApiIndexService } from '../ApiIndexService';
import { IndexServiceError } from '../IndexService';

const BASE = 'https://api.test';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeService(fetchImpl: typeof fetch, extra: Record<string, unknown> = {}) {
  return new ApiIndexService({ baseUrl: BASE, fetchImpl, timeoutMs: 50, ...extra });
}

const META = {
  years: [2019, 2020],
  season: { startMonth: 1, endMonth: 3 },
  cloudRule: 'CFMask',
  composite: 'median' as const,
  collection: ['LANDSAT/LC08/C02/T1_L2'],
  palette: ['#8C510A', '#00441B'],
  domain: { NDVI: [-0.1, 0.9] as [number, number], SAVI: [-0.1, 1] as [number, number] },
};

describe('ApiIndexService requests', () => {
  it('builds contract URLs against the configured base, without a trailing slash', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ rows: [] }));
    const service = new ApiIndexService({ baseUrl: `${BASE}/`, fetchImpl: fetchImpl as never });

    await service.getStats('NDVI', 2019);
    await service.getSeries('SAVI');
    await service.getScenes(2020);

    const urls = fetchImpl.mock.calls.map((call) => (call as unknown as [string])[0]);
    expect(urls).toEqual([
      `${BASE}/api/stats?index=NDVI&year=2019`,
      `${BASE}/api/stats/series?index=SAVI`,
      `${BASE}/api/scenes?year=2020`,
    ]);
  });

  it('parses stats rows, nulls included', async () => {
    const rows = [
      { zoneId: 'central_dune', year: 2019, index: 'NDVI', mean: null, sd: null, validPixels: 0, totalPixels: 1910 },
    ];
    const service = makeService(vi.fn(async () => jsonResponse({ rows })) as never);
    await expect(service.getStats('NDVI', 2019)).resolves.toEqual({ rows });
  });

  it('reports itself as real data', () => {
    expect(makeService(vi.fn() as never).isSample).toBe(false);
  });
});

describe('ApiIndexService caching', () => {
  it('caches meta, stats, series and scenes per parameter set', async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      url.includes('/meta') ? jsonResponse(META) : jsonResponse({ rows: [] }),
    );
    const service = makeService(fetchImpl as never);

    await service.getMeta();
    await service.getMeta();
    await service.getStats('NDVI', 2019);
    await service.getStats('NDVI', 2019);
    await service.getStats('NDVI', 2020);

    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('does not cache a failure, so a retry can succeed', async () => {
    let call = 0;
    const fetchImpl = vi.fn(async () => {
      call += 1;
      return call === 1 ? jsonResponse({ error: { code: 'BAD_REQUEST', message: 'no' } }, 400) : jsonResponse({ rows: [] });
    });
    const service = makeService(fetchImpl as never);

    await expect(service.getStats('NDVI', 2019)).rejects.toBeInstanceOf(IndexServiceError);
    await expect(service.getStats('NDVI', 2019)).resolves.toEqual({ rows: [] });
  });

  it('clearCache forces a fresh request', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(META));
    const service = makeService(fetchImpl as never);
    await service.getMeta();
    service.clearCache();
    await service.getMeta();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe('ApiIndexService tile expiry', () => {
  const tileAt = (expiresAt: string) => ({
    urlTemplate: 'https://earthengine.googleapis.com/v1/maps/abc/tiles/{z}/{x}/{y}',
    attribution: 'Landsat data: USGS, processed in Google Earth Engine',
    expiresAt,
  });

  it('reuses an unexpired tile template', async () => {
    let now = 1_000_000;
    const fetchImpl = vi.fn(async () => jsonResponse(tileAt(new Date(now + 60_000).toISOString())));
    const service = makeService(fetchImpl as never, { now: () => now });

    await service.getTiles('NDVI', 2019);
    now += 10_000;
    await service.getTiles('NDVI', 2019);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('re-requests once the template has expired', async () => {
    let now = 1_000_000;
    const fetchImpl = vi.fn(async () => jsonResponse(tileAt(new Date(now + 30_000).toISOString())));
    const service = makeService(fetchImpl as never, { now: () => now });

    await service.getTiles('NDVI', 2019);
    now += 31_000;
    await service.getTiles('NDVI', 2019);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('treats 204 as "no raster available" rather than an error', async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    const service = makeService(fetchImpl as never);
    await expect(service.getTiles('NDVI', 2019)).resolves.toBeNull();
  });
});

describe('ApiIndexService error handling', () => {
  it('surfaces the contract error code and message', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'ENGINE_ERROR', message: 'reduceRegion failed' } }, 500),
    );
    const service = makeService(fetchImpl as never);

    await expect(service.getStats('NDVI', 2019)).rejects.toMatchObject({
      code: 'ENGINE_ERROR',
      message: 'reduceRegion failed',
      status: 500,
    });
  });

  it('retries once on a 5xx and succeeds on the second attempt', async () => {
    let call = 0;
    const fetchImpl = vi.fn(async () => {
      call += 1;
      return call === 1
        ? jsonResponse({ error: { code: 'ENGINE_ERROR', message: 'boom' } }, 500)
        : jsonResponse({ rows: [] });
    });
    const service = makeService(fetchImpl as never);

    await expect(service.getStats('NDVI', 2019)).resolves.toEqual({ rows: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 4xx', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'BAD_REQUEST', message: "Unknown index 'EVI'" } }, 400),
    );
    const service = makeService(fetchImpl as never);

    await expect(service.getStats('EVI' as never, 2019)).rejects.toMatchObject({ status: 400 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('retries once on a network error, then gives up', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const service = makeService(fetchImpl as never);

    await expect(service.getSeries('NDVI')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('turns an aborted request into a TIMEOUT error', async () => {
    const fetchImpl = vi.fn(async () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      throw err;
    });
    const service = makeService(fetchImpl as never);

    await expect(service.getSeries('NDVI')).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('falls back to an HTTP code when the error body is not contract-shaped', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('<html>502</html>', { status: 502, statusText: 'Bad Gateway' }),
    );
    const service = makeService(fetchImpl as never, { retries: 0 });

    await expect(service.getSeries('NDVI')).rejects.toMatchObject({ code: 'HTTP_502' });
  });

  it('passes an abort signal with every request', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(META));
    const service = makeService(fetchImpl as never);
    await service.getMeta();
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[1].signal).toBeInstanceOf(AbortSignal);
  });
});
