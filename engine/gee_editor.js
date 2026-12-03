// ===== Kwale Dune Recovery Monitor: NDVI/SAVI engine (Earth Engine Code Editor) =====
// Same method as engine/update_indices.py. Use this to inspect composites and check results.
// ---------- CONFIG ----------
var ASSETS = 'projects/environmental-audit-499215/assets/kwale';
var BUCKET = 'YOUR_TILE_BUCKET';           // set after the bucket is created
var START_YEAR = 2000, END_YEAR = 2025;
var SEASON = {start: 1, end: 3};           // Jan–Mar dry season
var MAX_SCENE_CLOUD = 60;                  // scene-level filter (%), pixels masked below
var USE_L7 = true;                         // Landsat 7 (SLC-off gaps after May 2003)
var HARMONISE_TO_OLI = true;               // Roy et al. (2016) TM/ETM+ -> OLI coefficients
var EDGE_BUFFER_M = -30;                   // shrink zones by one pixel to avoid mixed edge pixels
var CRS = 'EPSG:32637';                    // Landsat grid (UTM 37N, negative northings)
var PALETTE = ['8C510A','D8B365','F6E8C3','C7E9C0','74C476','238B45','00441B'];
var VIS = {NDVI: {min: -0.1, max: 0.9, palette: PALETTE},
           SAVI: {min: -0.1, max: 1.0, palette: PALETTE}};

var zonesRaw = ee.FeatureCollection(ASSETS + '/zones');
var zones = zonesRaw.map(function (f) { return f.buffer(EDGE_BUFFER_M); });
var water = ee.FeatureCollection(ASSETS + '/water');
var region = ee.FeatureCollection(ASSETS + '/study_area').geometry();
var landMask = ee.Image(1).paint(water, 0).selfMask();   // water = masked

// ---------- LANDSAT PREP ----------
var KEEP = ['system:time_start','LANDSAT_PRODUCT_ID','DATE_ACQUIRED','CLOUD_COVER','SPACECRAFT_ID'];

function maskScale(img) {
  var qa = img.select('QA_PIXEL');
  var clear = qa.bitwiseAnd(1 << 1).eq(0)        // dilated cloud
      .and(qa.bitwiseAnd(1 << 2).eq(0))          // cirrus (OLI only; 0 for TM/ETM+)
      .and(qa.bitwiseAnd(1 << 3).eq(0))          // cloud
      .and(qa.bitwiseAnd(1 << 4).eq(0));         // cloud shadow
  var unsat = img.select('QA_RADSAT').eq(0);
  var sr = img.select('SR_B.').multiply(0.0000275).add(-0.2);
  return sr.updateMask(clear).updateMask(unsat);
}
function prepTM(img) {      // Landsat 5 TM / 7 ETM+: red = B3, NIR = B4
  var sr = maskScale(img);
  var red = sr.select('SR_B3'), nir = sr.select('SR_B4');
  if (HARMONISE_TO_OLI) { red = red.multiply(0.9047).add(0.0061); nir = nir.multiply(0.8462).add(0.0412); }
  return ee.Image(ee.Image.cat(red.rename('red'), nir.rename('nir')).copyProperties(img, KEEP));
}
function prepOLI(img) {     // Landsat 8/9 OLI: red = B4, NIR = B5
  var sr = maskScale(img);
  return ee.Image(ee.Image.cat(sr.select('SR_B4').rename('red'), sr.select('SR_B5').rename('nir')).copyProperties(img, KEEP));
}
function addIndices(img) {
  var ndvi = img.normalizedDifference(['nir', 'red']).rename('NDVI');
  var savi = img.expression('1.5 * (N - R) / (N + R + 0.5)', {N: img.select('nir'), R: img.select('red')}).rename('SAVI');
  return img.addBands([ndvi, savi]);
}
function load(id, prep) {
  return ee.ImageCollection(id).filterBounds(region)
    .filter(ee.Filter.calendarRange(SEASON.start, SEASON.end, 'month'))
    .filter(ee.Filter.lt('CLOUD_COVER', MAX_SCENE_CLOUD))
    .map(prep);
}
var landsat = load('LANDSAT/LT05/C02/T1_L2', prepTM)
  .merge(load('LANDSAT/LC08/C02/T1_L2', prepOLI))
  .merge(load('LANDSAT/LC09/C02/T1_L2', prepOLI));
if (USE_L7) landsat = landsat.merge(load('LANDSAT/LE07/C02/T1_L2', prepTM));
landsat = landsat.map(addIndices);

// ---------- YEARLY COMPOSITE ----------
function composite(y) {
  y = ee.Number(y);
  var c = landsat.filter(ee.Filter.calendarRange(y, y, 'year'));
  var empty = ee.Image.constant([0, 0]).rename(['NDVI', 'SAVI']).updateMask(ee.Image(0));
  var img = ee.Image(ee.Algorithms.If(c.size().gt(0), c.select(['NDVI', 'SAVI']).median(), empty));
  return img.toFloat().updateMask(landMask).clip(region).set({year: y, n_scenes: c.size()});
}

// ---------- ZONE STATISTICS ----------
var reducer = ee.Reducer.mean().combine(ee.Reducer.stdDev(), '', true).combine(ee.Reducer.count(), '', true);
function yearStats(y) {
  var comp = composite(y);
  var img = comp.addBands(ee.Image(1).updateMask(landMask).rename('total').toFloat());
  return img.reduceRegions({collection: zones, reducer: reducer, scale: 30, crs: CRS})
    .map(function (f) {
      return ee.Feature(null, f.toDictionary()).set({year: ee.Number(y).toInt(), n_scenes: comp.get('n_scenes')});
    });
}
var stats = ee.FeatureCollection(ee.List.sequence(START_YEAR, END_YEAR).map(yearStats)).flatten();

var scenes = ee.FeatureCollection(landsat.filter(ee.Filter.calendarRange(START_YEAR, END_YEAR, 'year')).map(function (img) {
  return ee.Feature(null, {year: ee.Date(img.get('system:time_start')).get('year'), id: img.get('LANDSAT_PRODUCT_ID'),
    date: img.get('DATE_ACQUIRED'), cloud_pct: img.get('CLOUD_COVER'), sensor: img.get('SPACECRAFT_ID')});
}));

// ---------- CHECKS ----------
var TEST_YEAR = 2020;
Map.centerObject(zonesRaw, 13);
Map.addLayer(composite(TEST_YEAR).select('NDVI'), VIS.NDVI, 'NDVI ' + TEST_YEAR);
Map.addLayer(composite(TEST_YEAR).select('SAVI'), VIS.SAVI, 'SAVI ' + TEST_YEAR, false);
Map.addLayer(zonesRaw.style({color: 'D55E00', fillColor: '00000000', width: 2}), {}, 'Zones');
Map.addLayer(zones.style({color: '1F4E79', fillColor: '00000000', width: 1}), {}, 'Zones (-30 m, used for stats)', false);
print('Scenes per year', scenes.aggregate_histogram('year'));
print(ui.Chart.feature.groups(stats, 'year', 'NDVI_mean', 'zone_id')
  .setOptions({title: 'Mean NDVI per zone (Jan–Mar)', vAxis: {title: 'NDVI'}, hAxis: {format: '####'}}));

// ---------- EXPORTS (click Run in the Tasks tab) ----------
Export.table.toDrive({collection: stats, description: 'kwale_zone_stats', fileFormat: 'CSV',
  selectors: ['zone_id','name','type','year','n_scenes','NDVI_mean','NDVI_stdDev','NDVI_count','SAVI_mean','SAVI_stdDev','SAVI_count','total_count']});
Export.table.toDrive({collection: scenes, description: 'kwale_scenes', fileFormat: 'CSV',
  selectors: ['year','id','date','cloud_pct','sensor']});
if (BUCKET !== 'YOUR_TILE_BUCKET') {
  ['NDVI', 'SAVI'].forEach(function (idx) {          // one test year; the scheduled script does the rest
    Export.map.toCloudStorage({image: composite(TEST_YEAR).select(idx).visualize(VIS[idx]),
      description: 'tiles_' + idx + '_' + TEST_YEAR, bucket: BUCKET, path: 'tiles/' + idx + '/' + TEST_YEAR,
      fileFormat: 'png', writePublicTiles: false, minZoom: 10, maxZoom: 14, region: region, skipEmptyTiles: true});
  });
}
