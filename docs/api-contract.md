# API contract — Kwale Dune Recovery Monitor

> **Status.** The deployed site does **not** use this HTTP API. It reads static JSON
> committed by the Earth Engine workflow; that file contract is documented in
> [§ Static file contract](#static-file-contract) at the end of this document and is
> what `StaticIndexService` implements. The HTTP contract below remains the
> specification for a future backend, and `ApiIndexService` plus `MockIndexService`
> still implement it exactly, so a server can be dropped in by setting
> `VITE_DATA_SOURCE=api`.

Version 0.1 (draft, 2026-11-17)

The analysis engine is Google Earth Engine. The front end **never** calls Earth
Engine directly: it only calls the endpoints below, which the backend serves.
All Earth Engine credentials stay server-side.

- Base URL: `VITE_API_BASE_URL` (no trailing slash), e.g. `http://localhost:8080`
- All responses are `application/json; charset=utf-8`
- `index` is `"NDVI"` or `"SAVI"` (case-sensitive)
- `year` is a four-digit integer that appears in `GET /api/meta` → `years`
- Numbers are unrounded; rounding for display is the front end's business
- A missing statistic is `null`, never `0`

`src/services/MockIndexService.ts` implements these shapes exactly, so the mock
and the real backend are interchangeable.

---

## `GET /api/meta`

Study design and visualisation parameters. Called once on load.

```json
{
  "years": [2000, 2001, "…", 2025],
  "season": { "startMonth": 1, "endMonth": 3 },
  "cloudRule": "CFMask: pixels flagged cloud, cloud shadow, dilated cloud or snow are masked; scenes with >60% scene cloud cover are excluded",
  "composite": "median",
  "collection": [
    "LANDSAT/LT05/C02/T1_L2",
    "LANDSAT/LE07/C02/T1_L2",
    "LANDSAT/LC08/C02/T1_L2",
    "LANDSAT/LC09/C02/T1_L2"
  ],
  "palette": ["#8C510A", "#D8B365", "#F6E8C3", "#C7E9C0", "#74C476", "#238B45", "#00441B"],
  "domain": { "NDVI": [-0.1, 0.9], "SAVI": [-0.1, 1.0] }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `years` | `number[]` | Ascending. Years with no usable scene are still listed; their statistics come back `null`. |
| `season` | `{startMonth, endMonth}` | 1-based, inclusive. The dry-season compositing window. |
| `cloudRule` | `string` | Human-readable; shown verbatim in the methods drawer. |
| `composite` | `"median"` | Per-pixel reducer across the season's scenes. |
| `collection` | `string[]` | Earth Engine collection ids actually used. |
| `palette` | `string[]` | Must equal `INDEX_PALETTE` in `src/config/palette.ts`. |
| `domain` | `{NDVI, SAVI}` | `[min, max]` display domain per index. Values outside are clamped. |

## `GET /api/tiles?index=&year=`

An XYZ tile template for the index raster, as produced by Earth Engine
`getMapId()`. Earth Engine map ids are short-lived.

```json
{
  "urlTemplate": "https://earthengine.googleapis.com/v1/projects/ee-x/maps/abc123/tiles/{z}/{x}/{y}",
  "attribution": "Landsat data: USGS, processed in Google Earth Engine",
  "expiresAt": "2026-11-17T12:30:00.000Z"
}
```

- `urlTemplate` uses the `{z}/{x}/{y}` placeholders Leaflet expects.
- The front end re-requests the endpoint once `expiresAt` has passed, and
  caches the response per `index`+`year` until then.
- `204 No Content` (or `urlTemplate: null`) means no raster is available for
  that index/year; the map then shows a "raster preview not connected" notice
  instead of an error.

## `GET /api/stats?index=&year=`

Zonal statistics for one index and one year, one row per **available** zone.

```json
{
  "rows": [
    {
      "zoneId": "central_dune",
      "year": 2019,
      "index": "NDVI",
      "mean": 0.412,
      "sd": 0.087,
      "validPixels": 1684,
      "totalPixels": 1910
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `zoneId` | `string` | Matches `zone_id` in `zones.geojson`. |
| `year` | `number` | Echoes the request. |
| `index` | `"NDVI" \| "SAVI"` | Echoes the request. |
| `mean`, `sd` | `number \| null` | `null` together when `validPixels === 0`. |
| `validPixels` | `number` | Unmasked pixels after the cloud rule **and** after the water mask. |
| `totalPixels` | `number` | Pixels in the zone at 30 m, before masking. |

Water bodies in `water.geojson` are excluded by the engine, so they never
contribute to `validPixels`. The front end flags a row as "low data quality"
when `validPixels / totalPixels < 0.7`.

## `GET /api/stats/series?index=`

The same row shape, for every year and every available zone. Used by the
figures and the CSV export. Sorted by `zoneId`, then `year`.

```json
{ "rows": [ { "zoneId": "central_dune", "year": 2000, "index": "NDVI", "mean": 0.701, "sd": 0.052, "validPixels": 1832, "totalPixels": 1910 } ] }
```

## `GET /api/scenes?year=`

The scenes that went into that year's composite, for the methods drawer.

```json
{
  "scenes": [
    { "id": "LC08_166062_20190118", "date": "2019-01-18", "cloudPct": 7.4, "sensor": "LANDSAT_8" }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | `string` | Earth Engine image id (`system:index`). |
| `date` | `string` | `YYYY-MM-DD`, acquisition date. |
| `cloudPct` | `number` | Scene-level cloud cover, percent. |
| `sensor` | `string` | e.g. `LANDSAT_5`, `LANDSAT_7`, `LANDSAT_8`, `LANDSAT_9`. |

An empty `scenes` array is valid and means no scene passed the cloud rule.

---

## Errors

Any non-2xx response carries:

```json
{ "error": { "code": "BAD_REQUEST", "message": "Unknown index 'EVI'" } }
```

| HTTP | `code` | When |
| --- | --- | --- |
| 400 | `BAD_REQUEST` | Missing or unparseable `index` / `year`. |
| 404 | `NOT_FOUND` | Year outside `meta.years`, or unknown zone. |
| 429 | `RATE_LIMITED` | Earth Engine quota exhausted; `Retry-After` set if known. |
| 500 | `ENGINE_ERROR` | Earth Engine computation failed. |
| 504 | `ENGINE_TIMEOUT` | Earth Engine did not return in time. |

Client behaviour (`ApiIndexService`): 30 s timeout, one retry on network error
/ timeout / 5xx, no retry on 4xx, in-memory cache per endpoint and parameters.

## Notes for the backend

- Earth Engine zonal reductions can take several seconds; the front end shows a
  loading state and does not treat slowness as failure before the timeout.
- `palette` and `domain` must stay identical to `src/config/palette.ts` so that
  the raster tiles and the front-end legend describe the same thing.
- Statistics are expected at Landsat native 30 m resolution.


---

## Static file contract

What the deployed site actually reads. `engine/update_indices.py` writes these into
`public/data/` and the workflow commits them; the front end fetches them as plain
static assets, relative to the Vite base URL.

### `data/meta.json`

Everything in the HTTP `GET /api/meta` response, plus the fields the engine adds:

```jsonc
{
  "years": [2000, "…", 2026],          // authoritative: the UI's year range follows this
  "season": { "startMonth": 1, "endMonth": 3 },
  "cloudRule": "Scenes < 60% cloud; QA_PIXEL cloud, cloud shadow, dilated cloud and cirrus masked; saturated pixels removed",
  "composite": "median of per-scene indices",
  "harmonisedToOLI": true,             // Roy et al. (2016) TM/ETM+ -> OLI
  "edgeBufferM": -30,                  // inward buffer applied to every zone
  "lowQualityThreshold": 0.7,
  "collection": ["LANDSAT/LT05/C02/T1_L2", "…"],
  "palette": ["#8C510A", "…", "#00441B"],
  "domain": { "NDVI": [-0.1, 0.9], "SAVI": [-0.1, 1.0] },
  "rehabYearInferred": { "central_dune": 2021, "bumamani": null },  // null = not yet detected
  "rehabRule": "First year after a zone's NDVI minimum whose value stays at least 0.1 above that minimum for 2 consecutive good-quality years; null when no such year exists yet",
  "baseline": {
    "years": [2000, 2012],
    "note": "Each mined zone's own pre-mining mean…",
    "means": { "central_dune": { "NDVI": 0.5912, "SAVI": 0.3301 } }
  },
  "vectors": { "…": "see below" },
  "generatedAt": "2026-11-30T08:46:00+00:00"
}
```

`years` is authoritative: the engine decides which seasons are complete, and the UI
adopts that range, so a newly processed year appears with no code change.

`rehabYearInferred` is an inference, not a record, and the UI labels it as one. A
`rehab_year` in `zones.geojson` always takes precedence. A `null` value means the
engine looked and found no sustained recovery, which the UI shows as "not yet
detected"; a zone absent from the object was never assessed.

`baseline.means` is the denominator of the second recovery measure: the zone's own
mean over good-quality years inside `baseline.years`, per index. It exists because the
dune blocks were never closed-canopy forest, so the forest ratio understates recovery.

### `data/stats.json`

```jsonc
{ "rows": [ {
  "zoneId": "central_dune",
  "zoneType": "mined",                 // extra vs the HTTP contract
  "year": 2026,
  "index": "NDVI",
  "mean": 0.4822, "sd": 0.1103,        // null together when validPixels is 0
  "validPixels": 1700, "totalPixels": 1910,
  "nScenes": 8                         // extra vs the HTTP contract
} ] }
```

One row per zone × year × index, for every zone in `zones.geojson`. Water is already
excluded, and the counts are taken after the −30 m zone buffer.

### `data/scenes.json`

Keyed by year as a string, rather than one request per year:

```jsonc
{ "2026": [ { "id": "LC09_…", "date": "2026-01-18", "cloudPct": 7.4, "sensor": "LANDSAT_9" } ] }
```

### `data/index_vectors/<INDEX>/<year>.geojson`

The classified vector index layer that replaces raster tiles, described by
`meta.vectors`:

```jsonc
{
  "urlTemplate": "data/index_vectors/{index}/{year}.geojson",
  "classes": { "NDVI": [ { "c": 0, "min": -0.1, "max": 0.0429, "color": "#8C510A" } ] },
  "analysisScaleM": 30,
  "contextScaleM": 60,
  "minPolygonPixels": 2,
  "available": ["NDVI:2026", "SAVI:2026"],   // what the last run wrote
  "layers": { "NDVI:2026": { "polygons": 2568, "contextScaleM": 60, "detailScaleM": 30, "sizeKb": 1024.0 } },
  "note": "Classified vector polygons, not raster tiles…"
}
```

Each file is a `FeatureCollection` whose features carry two properties: `c`, the
palette class index into `meta.vectors.classes[index]`, and `r`, the scale in metres
the polygon was cut at (30 inside the zones, 60 or 90 elsewhere).

Consumer rules, all implemented by `StaticIndexService`:

- A year absent from `available` is **not** requested.
- A 404, an empty `features` array, or a network failure means "no index layer for
  this year", which the map reports as a notice — never an error banner. An
  `incremental` run writes only the newest season, so older years legitimately
  have none.
- The layer must be drawn non-interactively, so clicks reach the zone polygons.
