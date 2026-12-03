"""Kwale Dune Recovery Monitor - Earth Engine engine (scheduled run).

Computes yearly dry-season NDVI/SAVI composites from Landsat 5/7/8/9 Collection 2
Level-2, zone statistics, scene lists and inferred rehabilitation years, writes
public/data/{stats,scenes,meta}.json and classified vector index layers to
public/data/index_vectors/<INDEX>/<year>.geojson.

Geometries are read from the same public/data/*.geojson the front end uses, so the
two cannot drift apart and no Earth Engine asset or staging bucket is required.

The index layers are vector, not raster: each composite is binned into the seven
palette classes and vectorised. Drawn without outlines they read like a raster,
weigh ~90 KB gzipped, need no tile server or Cloud Storage bucket, and leave zone
clicks and pop-ups working because the shading layer is non-interactive.

Usage:  python engine/update_indices.py [incremental|full]
Env:    EE_PROJECT (e.g. environmental-audit-499215) - required, no default
Auth:   EE_SERVICE_ACCOUNT_KEY (JSON key, optional) - otherwise Application
        Default Credentials (gcloud login locally, Workload Identity on GitHub).
"""
import datetime
import json
import os
import sys
import time

import ee

PROJECT = os.environ["EE_PROJECT"]
OUT = "public/data"
GEO = OUT                                  # zone/water/study-area GeoJSON live here

START_YEAR, SEASON = 2000, (1, 3)          # Jan-Mar dry season
MAX_SCENE_CLOUD = 60                       # scene-level filter (%); pixels masked via QA_PIXEL
USE_L7 = True                              # Landsat 7 (SLC-off gaps after May 2003)
HARMONISE = True                           # Roy et al. (2016) TM/ETM+ -> OLI coefficients
EDGE_BUFFER_M = -30                        # shrink zones by one pixel to avoid mixed edge pixels
CRS = "EPSG:32637"                         # Landsat grid (UTM 37N, negative northings)
LOW_QUALITY = 0.7                          # valid-pixel fraction below which a year is flagged
REHAB_RISE = 0.1                           # NDVI a zone must gain above its minimum to count
REHAB_SUSTAIN = 2                          # ...and hold for this many consecutive years
BASELINE_YEARS = (2000, 2012)              # pre-mining reference window for the baseline ratio
PALETTE = ["8C510A", "D8B365", "F6E8C3", "C7E9C0", "74C476", "238B45", "00441B"]
VIS = {"NDVI": {"min": -0.1, "max": 0.9, "palette": PALETTE},
       "SAVI": {"min": -0.1, "max": 1.0, "palette": PALETTE}}
KEEP = ["system:time_start", "LANDSAT_PRODUCT_ID", "DATE_ACQUIRED", "CLOUD_COVER", "SPACECRAFT_ID"]
COLLECTIONS = {"LT05": "LANDSAT/LT05/C02/T1_L2", "LE07": "LANDSAT/LE07/C02/T1_L2",
               "LC08": "LANDSAT/LC08/C02/T1_L2", "LC09": "LANDSAT/LC09/C02/T1_L2"}

# ---- vector index layers (display only; statistics stay at 30 m) ----
ANALYSIS_SCALE = 30                        # native Landsat grid, used inside the zones
CONTEXT_SCALE = 60                         # coarser shading across the rest of the study area
FALLBACK_SCALE = 90                        # retry scale if a year fragments past the getInfo cap
COORD_PRECISION = 5                        # ~1 m
MIN_POLYGON_PIXELS = 2                     # drop single-pixel speckle from the display layer
VECTOR_DIR = "index_vectors"


def init():
    key = os.environ.get("EE_SERVICE_ACCOUNT_KEY")
    if key:
        creds = ee.ServiceAccountCredentials(json.loads(key)["client_email"], key_data=key)
    else:
        import google.auth
        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/earthengine",
                                               "https://www.googleapis.com/auth/cloud-platform"])
    ee.Initialize(creds, project=PROJECT)


init()


def load_geojson(name):
    with open(os.path.join(GEO, name), encoding="utf-8") as fh:
        return ee.FeatureCollection(json.load(fh))


zones_raw = load_geojson("zones.geojson")
zones = zones_raw.map(lambda f: f.buffer(EDGE_BUFFER_M))
water = load_geojson("water.geojson")
region = load_geojson("study_area.geojson").geometry()
zones_geom = zones_raw.geometry()
land = ee.Image(1).paint(water, 0).selfMask()          # water bodies masked


def mask_scale(img):
    qa = img.select("QA_PIXEL")
    clear = (qa.bitwiseAnd(1 << 1).eq(0)                 # dilated cloud
             .And(qa.bitwiseAnd(1 << 2).eq(0))           # cirrus (OLI only)
             .And(qa.bitwiseAnd(1 << 3).eq(0))           # cloud
             .And(qa.bitwiseAnd(1 << 4).eq(0)))          # cloud shadow
    sr = img.select("SR_B.").multiply(0.0000275).add(-0.2)
    return sr.updateMask(clear).updateMask(img.select("QA_RADSAT").eq(0))


def prep_tm(img):                                        # Landsat 5/7: red B3, NIR B4
    sr = mask_scale(img)
    red, nir = sr.select("SR_B3"), sr.select("SR_B4")
    if HARMONISE:
        red, nir = red.multiply(0.9047).add(0.0061), nir.multiply(0.8462).add(0.0412)
    return ee.Image(ee.Image.cat(red.rename("red"), nir.rename("nir")).copyProperties(img, KEEP))


def prep_oli(img):                                       # Landsat 8/9: red B4, NIR B5
    sr = mask_scale(img)
    return ee.Image(ee.Image.cat(sr.select("SR_B4").rename("red"),
                                 sr.select("SR_B5").rename("nir")).copyProperties(img, KEEP))


def add_indices(img):
    ndvi = img.normalizedDifference(["nir", "red"]).rename("NDVI")
    savi = img.expression("1.5 * (N - R) / (N + R + 0.5)",
                          {"N": img.select("nir"), "R": img.select("red")}).rename("SAVI")
    return img.addBands([ndvi, savi])


def load(cid, prep):
    return (ee.ImageCollection(cid).filterBounds(region)
            .filter(ee.Filter.calendarRange(SEASON[0], SEASON[1], "month"))
            .filter(ee.Filter.lt("CLOUD_COVER", MAX_SCENE_CLOUD)).map(prep))


landsat = (load(COLLECTIONS["LT05"], prep_tm)
           .merge(load(COLLECTIONS["LC08"], prep_oli))
           .merge(load(COLLECTIONS["LC09"], prep_oli)))
if USE_L7:
    landsat = landsat.merge(load(COLLECTIONS["LE07"], prep_tm))
landsat = landsat.map(add_indices)


def composite(y):
    y = ee.Number(y)
    c = landsat.filter(ee.Filter.calendarRange(y, y, "year"))
    empty = ee.Image.constant([0, 0]).rename(["NDVI", "SAVI"]).updateMask(ee.Image(0))
    img = ee.Image(ee.Algorithms.If(c.size().gt(0), c.select(["NDVI", "SAVI"]).median(), empty))
    return img.toFloat().updateMask(land).clip(region).set({"year": y, "n_scenes": c.size()})


reducer = (ee.Reducer.mean().combine(ee.Reducer.stdDev(), "", True)
           .combine(ee.Reducer.count(), "", True))


def year_stats(y):
    comp = composite(y)
    img = comp.addBands(ee.Image(1).updateMask(land).rename("total").toFloat())
    fc = img.reduceRegions(collection=zones, reducer=reducer, scale=30, crs=CRS)
    return fc.map(lambda f: ee.Feature(None, f.toDictionary())
                  .set({"year": ee.Number(y).toInt(), "n_scenes": comp.get("n_scenes")}))


def fetch_year_stats(years):
    """One request per year.

    Mapping reduceRegions over every year in a single request trips Earth Engine's
    "Too many concurrent aggregations" limit, so the years are fetched one at a
    time. The numbers are identical; only the request shape differs.
    """
    feats = []
    for y in years:
        for attempt in (1, 2, 3):
            try:
                feats.extend(year_stats(y).getInfo()["features"])
                break
            except ee.EEException as err:
                if attempt == 3:
                    raise
                wait = 5 * attempt
                print(f"   {y}: {str(err)[:60]} - retrying in {wait}s")
                time.sleep(wait)
        print(f"   {y}: stats fetched")
    return feats


# ---------------------------------------------------------------------------
# vector index layers
# ---------------------------------------------------------------------------

def class_breaks(index):
    """Lower edge of each palette class across the index display domain."""
    lo, hi = VIS[index]["min"], VIS[index]["max"]
    step = (hi - lo) / len(PALETTE)
    return [lo + step * i for i in range(len(PALETTE))]


def classify(img, index):
    """Bin a composite into the palette classes, keeping the composite's mask."""
    classed = ee.Image(0)
    for i, edge in enumerate(class_breaks(index)):
        classed = classed.where(img.gte(edge), i)
    return classed.updateMask(img.mask()).toByte().rename("c")


def round_geometry(geom, nd=COORD_PRECISION):
    t = geom.get("type")
    if t == "Polygon":
        return {"type": t, "coordinates": [[[round(x, nd), round(y, nd)] for x, y in ring]
                                           for ring in geom["coordinates"]]}
    if t == "MultiPolygon":
        return {"type": t, "coordinates": [[[[round(x, nd), round(y, nd)] for x, y in ring]
                                            for ring in poly] for poly in geom["coordinates"]]}
    return geom


def vectorise(classed, geometry, scale):
    """Classified pixels to polygons, with display-only tidying.

    Single-pixel speckle is dropped and the survivors are simplified at half the
    cut scale. Both are cosmetic: they shrink the file by about a third, remove
    noise no one could read anyway, and never touch the statistics, which are
    reduced from the 30 m raster independently of this layer.
    """
    vec = classed.reduceToVectors(geometry=geometry, scale=scale, geometryType="polygon",
                                  eightConnected=False, labelProperty="c",
                                  maxPixels=1e9, crs=CRS)
    min_area = MIN_POLYGON_PIXELS * scale * scale
    vec = vec.map(lambda f: f.set("a", f.geometry().area(scale / 4)))
    vec = vec.filter(ee.Filter.gte("a", min_area))
    return vec.map(lambda f: f.simplify(scale / 2))


def vector_features(classed, geometry, scale):
    """Vectorise one extent, falling back to a coarser scale if it fragments too far.

    reduceToVectors is fetched with getInfo, which aborts past 5000 elements; a
    cloud-speckled year can fragment well beyond that, so the coarser retry keeps
    a thin year from failing the whole run.
    """
    attempts = [scale] + [s for s in (FALLBACK_SCALE, FALLBACK_SCALE * 2) if s > scale]
    for i, attempt_scale in enumerate(attempts):
        last = i == len(attempts) - 1
        try:
            gj = vectorise(classed, geometry, attempt_scale).getInfo()
        except ee.EEException as err:
            if "5000 elements" not in str(err):
                raise
            if not last:
                print(f"      fragmented at {attempt_scale} m, retrying at {attempts[i + 1]} m")
                continue
            # A year too speckled to vectorise is a display gap, not a failure:
            # the statistics are unaffected and the map reports no layer. Failing
            # here would throw away a long run over one cloudy season.
            print(f"      still fragmented at {attempt_scale} m - skipping this layer")
            return [], attempt_scale
        feats = [{"type": "Feature",
                  "properties": {"c": int(f["properties"]["c"]), "r": attempt_scale},
                  "geometry": round_geometry(f["geometry"])}
                 for f in gj["features"] if f.get("geometry")]
        return feats, attempt_scale
    return [], scale


def write_vector_layer(index, year):
    """One GeoJSON per index-year: coarse study-area context plus 30 m zone detail.

    Features carry only the palette class (c) and the scale they were cut at (r).
    The front end draws the context first and the zone detail over it, both with
    no stroke, so the pair reads as a continuous surface.
    """
    classed = classify(composite(year).select(index), index)
    context, context_scale = vector_features(classed, region, CONTEXT_SCALE)
    detail, detail_scale = vector_features(classed, zones_geom, ANALYSIS_SCALE)

    payload = {"type": "FeatureCollection",
               "index": index, "year": year,
               "contextScaleM": context_scale, "detailScaleM": detail_scale,
               "features": context + detail}

    path = os.path.join(OUT, VECTOR_DIR, index)
    os.makedirs(path, exist_ok=True)
    target = os.path.join(path, f"{year}.geojson")
    with open(target, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, separators=(",", ":"))
    size_kb = os.path.getsize(target) / 1024
    print(f"   {index} {year}: {len(context)} context + {len(detail)} zone polygons, "
          f"{size_kb:.0f} KB")
    return {"index": index, "year": year, "polygons": len(context) + len(detail),
            "contextScaleM": context_scale, "detailScaleM": detail_scale,
            "sizeKb": round(size_kb, 1)}


def good_series(rows, zone_id, index):
    """Year/value pairs for one zone and index, good-quality observations only."""
    return sorted(
        (r["year"], r["mean"]) for r in rows
        if r["zoneId"] == zone_id and r["index"] == index and r["mean"] is not None
        and r["totalPixels"] > 0 and r["validPixels"] >= LOW_QUALITY * r["totalPixels"]
    )


def detect_rehab_year(rows, zone_id):
    """First year after the NDVI minimum from which recovery is sustained.

    The zone must gain at least REHAB_RISE above its own minimum and hold that
    for REHAB_SUSTAIN consecutive years, both of good quality. Requiring the
    gain to persist stops a single wet season, or a cloud artefact, from being
    read as the start of rehabilitation.

    Returns None when no such year exists, which is the honest answer for a
    zone still being stripped or only just past its trough.
    """
    series = good_series(rows, zone_id, "NDVI")
    if len(series) < REHAB_SUSTAIN + 1:
        return None

    by_year = dict(series)
    min_year, min_value = min(series, key=lambda t: t[1])
    threshold = min_value + REHAB_RISE

    for year in range(min_year + 1, max(by_year) + 1):
        window = [year + k for k in range(REHAB_SUSTAIN)]
        values = [by_year.get(y) for y in window]
        if all(v is not None and v >= threshold for v in values):
            return year
    return None


def baseline_means(rows, zone_ids):
    """Each zone's own pre-mining mean, per index, over good-quality years.

    The reference forests are closed-canopy and the dune blocks never were, so a
    ratio against the forests understates recovery. This gives the alternative
    denominator: what the zone itself looked like before it was mined.
    """
    lo, hi = BASELINE_YEARS
    out = {}
    for zid in zone_ids:
        per_index = {}
        for index in ("NDVI", "SAVI"):
            values = [v for y, v in good_series(rows, zid, index) if lo <= y <= hi]
            if values:
                per_index[index] = round(sum(values) / len(values), 6)
        if per_index:
            out[zid] = per_index
    return out


def existing_layers():
    """Every index-year already on disk, so an incremental run does not drop the rest.

    meta.vectors.available is the front end's manifest: a year missing from it is
    never requested. Rebuilding it from only the layers this run wrote would hide
    every other year after an incremental refresh.
    """
    found = {}
    base = os.path.join(OUT, VECTOR_DIR)
    if not os.path.isdir(base):
        return found
    for index in sorted(os.listdir(base)):
        folder = os.path.join(base, index)
        if not os.path.isdir(folder):
            continue
        for name in sorted(os.listdir(folder)):
            if not name.endswith(".geojson"):
                continue
            year = name[:-len(".geojson")]
            if year.isdigit():
                found[f"{index}:{int(year)}"] = os.path.getsize(os.path.join(folder, name))
    return found


def main(mode):
    today = datetime.date.today()
    end_year = today.year if today.month > SEASON[1] else today.year - 1   # completed seasons only
    years = list(range(START_YEAR, end_year + 1))

    # ---- zone statistics ----
    print(f"zone statistics: {len(years)} years x {zones_raw.size().getInfo()} zones")
    feats = fetch_year_stats(years)
    rows = []
    for f in feats:
        p = f["properties"]
        for idx in ("NDVI", "SAVI"):
            rows.append({"zoneId": p["zone_id"], "zoneType": p.get("type"), "year": int(p["year"]),
                         "index": idx, "mean": p.get(f"{idx}_mean"), "sd": p.get(f"{idx}_stdDev"),
                         "validPixels": int(p.get(f"{idx}_count") or 0),
                         "totalPixels": int(p.get("total_count") or 0),
                         "nScenes": int(p.get("n_scenes") or 0)})
    rows.sort(key=lambda r: (r["zoneId"], r["index"], r["year"]))

    # ---- scenes used ----
    sc = ee.FeatureCollection(
        landsat.filter(ee.Filter.calendarRange(START_YEAR, end_year, "year")).map(
            lambda img: ee.Feature(None, {
                "year": ee.Date(img.get("system:time_start")).get("year"),
                "id": img.get("LANDSAT_PRODUCT_ID"), "date": img.get("DATE_ACQUIRED"),
                "cloudPct": img.get("CLOUD_COVER"), "sensor": img.get("SPACECRAFT_ID")}))
    ).getInfo()["features"]
    scenes = {}
    for f in sc:
        p = f["properties"]
        scenes.setdefault(str(int(p["year"])), []).append(
            {k: p[k] for k in ("id", "date", "cloudPct", "sensor")})
    for v in scenes.values():
        v.sort(key=lambda s: s["date"])

    # ---- rehabilitation start inferred from the imagery ----
    mined_ids = sorted({r["zoneId"] for r in rows if r["zoneType"] == "mined"})
    inferred = {zid: detect_rehab_year(rows, zid) for zid in mined_ids}
    baseline = baseline_means(rows, mined_ids)

    # ---- vector index layers ----
    vector_years = years if mode == "full" else [end_year]
    print(f"vector index layers ({mode}): {len(vector_years) * 2} layers")
    layers = []
    for y in vector_years:
        for idx in ("NDVI", "SAVI"):
            layers.append(write_vector_layer(idx, y))

    lo_hi = {k: [v["min"], v["max"]] for k, v in VIS.items()}
    classes = {idx: [{"c": i, "min": round(edge, 4),
                      "max": round(class_breaks(idx)[i + 1], 4) if i + 1 < len(PALETTE)
                      else lo_hi[idx][1],
                      "color": "#" + PALETTE[i]}
                     for i, edge in enumerate(class_breaks(idx))]
               for idx in VIS}

    meta = {
        "years": years,
        "season": {"startMonth": SEASON[0], "endMonth": SEASON[1]},
        "cloudRule": (f"Scenes < {MAX_SCENE_CLOUD}% cloud; QA_PIXEL cloud, cloud shadow, "
                      "dilated cloud and cirrus masked; saturated pixels removed"),
        "composite": "median of per-scene indices",
        "harmonisedToOLI": HARMONISE,
        "edgeBufferM": EDGE_BUFFER_M,
        "lowQualityThreshold": LOW_QUALITY,
        "collection": [COLLECTIONS[k] for k in ("LT05", "LE07", "LC08", "LC09") if k != "LE07" or USE_L7],
        "palette": ["#" + c for c in PALETTE],
        "domain": lo_hi,
        "vectors": {
            "urlTemplate": f"data/{VECTOR_DIR}/{{index}}/{{year}}.geojson",
            "classes": classes,
            "analysisScaleM": ANALYSIS_SCALE,
            "contextScaleM": CONTEXT_SCALE,
            "available": sorted(existing_layers()),
            "layers": {f'{l["index"]}:{l["year"]}': {k: l[k] for k in
                       ("polygons", "contextScaleM", "detailScaleM", "sizeKb")}
                       for l in layers},
            "minPolygonPixels": MIN_POLYGON_PIXELS,
            "note": ("Classified vector polygons, not raster tiles: statistics are computed at "
                     f"{ANALYSIS_SCALE} m, zone detail is cut at {ANALYSIS_SCALE} m and the "
                     f"surrounding study area at {CONTEXT_SCALE} m for file size."),
        },
        "rehabYearInferred": inferred,
        "rehabRule": (f"First year after a zone's NDVI minimum whose value stays at least "
                      f"{REHAB_RISE} above that minimum for {REHAB_SUSTAIN} consecutive "
                      "good-quality years; null when no such year exists yet"),
        "baseline": {
            "years": list(BASELINE_YEARS),
            "note": ("Each mined zone's own pre-mining mean over good-quality years in this "
                     "window. The dune blocks were never closed-canopy forest, so a ratio "
                     "against the reference forests understates recovery; the baseline ratio "
                     "measures a zone against what it was before it was mined."),
            "means": baseline,
        },
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    }

    os.makedirs(OUT, exist_ok=True)
    for name, obj in (("stats", {"rows": rows}), ("scenes", scenes), ("meta", meta)):
        with open(f"{OUT}/{name}.json", "w", encoding="utf-8") as fh:
            json.dump(obj, fh, indent=1)

    print(f"{len(rows)} stat rows, {sum(len(v) for v in scenes.values())} scenes, "
          f"{len(layers)} vector layers; inferred rehab years: {inferred}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "incremental")
