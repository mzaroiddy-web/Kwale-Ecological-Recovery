import {
  AttributionControl,
  LngLatBounds,
  Map as MaplibreMap,
  NavigationControl,
  Popup,
  ScaleControl,
  type GeoJSONSource,
  type LayerSpecification,
  type StyleSpecification,
} from 'maplibre-gl';
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM } from '../config/app';
import type { GeoBundle } from '../services/geoData';
import type { BasemapId, SurfaceState, TileState } from '../state/appState';
import type { ZoneView } from '../state/selectors';
import { BASEMAPS, basemapAttribution } from './basemaps';
import {
  buildSurfaceColorExpression,
  buildZoneFeatureCollection,
  LAYER_COLORS,
} from './layers';

export interface MapViewOptions {
  container: HTMLElement;
  onZoneClick?: (zoneId: string) => void;
  cornerLabel?: string;
}

type GeoData = Parameters<GeoJSONSource['setData']>[0];
const EMPTY_FC: GeoData = { type: 'FeatureCollection', features: [] };

function toLngLat(center: readonly [number, number]): [number, number] {
  const [c0, c1] = center;
  return Math.abs(c0) < 20 && Math.abs(c1) > 20 ? [c1, c0] : [c0, c1];
}

function computeBounds(geojson: unknown): LngLatBounds | null {
  const bounds = new LngLatBounds();
  let hasCoords = false;
  const extend = (coords: unknown): void => {
    if (!Array.isArray(coords)) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      bounds.extend([coords[0], coords[1]]);
      hasCoords = true;
    } else {
      for (const item of coords) extend(item);
    }
  };
  const fc = geojson as {
    features?: Array<{ geometry?: { coordinates?: unknown } }>;
    geometry?: { coordinates?: unknown };
  };
  if (Array.isArray(fc?.features)) {
    for (const f of fc.features) extend(f.geometry?.coordinates);
  } else if (fc?.geometry) {
    extend(fc.geometry.coordinates);
  }
  return hasCoords ? bounds : null;
}

function createWaterHatchImage(): { width: number; height: number; data: Uint8Array } | null {
  const size = 12;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = 'rgba(122, 155, 181, 0.22)';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#7A9BB5';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-2, size + 2);
  ctx.lineTo(size + 2, -2);
  ctx.moveTo(-2, 2);
  ctx.lineTo(2, -2);
  ctx.moveTo(size - 2, size + 2);
  ctx.lineTo(size + 2, size - 2);
  ctx.stroke();
  return {
    width: size,
    height: size,
    data: new Uint8Array(ctx.getImageData(0, 0, size, size).data.buffer),
  };
}

export class MapView {
  readonly map: MaplibreMap;
  private styleReady = false;
  private destroyed = false;

  private basemapId: BasemapId = 'light';
  private rasterUrl: string | null = null;
  private surfaceKey: string | null = null;
  private surfaceVisible = true;
  private opacity = 0.85;
  private zoneBounds = new Map<string, LngLatBounds>();
  private studyBounds: LngLatBounds | null = null;
  private selectedZoneId: string | null = null;

  private latestGeo: { bundle: GeoBundle; zoneViews: ZoneView[] } | null = null;
  private latestSurface: SurfaceState | null = null;
  private latestTile: TileState | null = null;

  private readonly onZoneClick?: (zoneId: string) => void;
  private readonly labelEl: HTMLElement | null = null;
  private readonly hoverPopup: Popup;
  private pendingFit: { kind: 'study' } | { kind: 'zone'; zoneId: string } | null = null;

  constructor(options: MapViewOptions) {
    this.onZoneClick = options.onZoneClick;
    const canvas = document.createElement('div');
    canvas.className = 'map-canvas';
    options.container.appendChild(canvas);

    const sources: StyleSpecification['sources'] = {
      'src-surface': { type: 'geojson', data: EMPTY_FC },
      'src-water': { type: 'geojson', data: EMPTY_FC },
      'src-study-area': { type: 'geojson', data: EMPTY_FC },
      'src-lease': { type: 'geojson', data: EMPTY_FC },
      'src-tsf': { type: 'geojson', data: EMPTY_FC },
      'src-zones': { type: 'geojson', data: EMPTY_FC },
    };

    const layers: LayerSpecification[] = [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f4f0' } },
    ];

    for (const def of BASEMAPS) {
      sources[`basemap-${def.id}`] = {
        type: 'raster',
        tiles: [def.url],
        tileSize: 256,
        maxzoom: def.maxZoom,
        attribution: basemapAttribution(def.id),
      };
      layers.push({
        id: `basemap-${def.id}`,
        type: 'raster',
        source: `basemap-${def.id}`,
        layout: { visibility: def.id === this.basemapId ? 'visible' : 'none' },
      });
    }

    layers.push(
      {
        id: 'index-surface',
        type: 'fill',
        source: 'src-surface',
        paint: { 'fill-color': '#F6E8C3', 'fill-opacity': this.opacity, 'fill-antialias': false },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'src-water',
        paint: { 'fill-color': LAYER_COLORS.water, 'fill-opacity': 0.35 },
      },
      {
        id: 'water-outline',
        type: 'line',
        source: 'src-water',
        paint: { 'line-color': LAYER_COLORS.water, 'line-width': 0.8 },
      },
      {
        id: 'study-area-outline',
        type: 'line',
        source: 'src-study-area',
        paint: { 'line-color': LAYER_COLORS.studyArea, 'line-width': 1.5
