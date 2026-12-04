import maplibregl from 'maplibre-gl';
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
  /** Short label drawn in the corner, e.g. "2019" in compare mode. */
  cornerLabel?: string;
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

/** Normalize [lat, lng] config centers (Leaflet convention) into [lng, lat] for MapLibre. */
function toLngLat(center: readonly [number, number]): [number, number] {
  const [c0, c1] = center;
  return Math.abs(c0) < 20 && Math.abs(c1) > 20 ? [c1, c0] : [c0, c1];
}

function computeBounds(geojson: unknown): maplibregl.LngLatBounds | null {
  const bounds = new maplibregl.LngLatBounds();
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

  const fc = geojson as { features?: Array<{ geometry?: { coordinates?: unknown } }>; geometry?: { coordinates?: unknown } };
  if (Array.isArray(fc?.features)) {
    for (const f of fc.features) extend(f.geometry?.coordinates);
  } else if (fc?.geometry) {
    extend(fc.geometry.coordinates);
  }

  return hasCoords ? bounds : null;
}

/** Generate a 12x12 diagonal hatch image for the water mask fill-pattern. */
function createWaterHatchImage(): { width: number; height: number; data: Uint8Array } {
  const size = 12;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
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
  const imgData = ctx.getImageData(0, 0, size, size);
  return { width: size, height: size, data: new Uint8Array(imgData.data.buffer) };
}

export class MapView {
  readonly map: maplibregl.Map;

  private basemapId: BasemapId = 'light';
  private rasterUrl: string | null = null;
  private surfaceKey: string | null = null;
  private surfaceVisible = true;
  private opacity = 0.85;

  private zoneBounds = new Map<string, maplibregl.LngLatBounds>();
  private studyBounds: maplibregl.LngLatBounds | null = null;
  private selectedZoneId: string | null = null;

  private readonly onZoneClick?: (zoneId: string) => void;
  private readonly labelEl: HTMLElement | null = null;
  private readonly hoverPopup: maplibregl.Popup;
  private pendingFit: { kind: 'study' } | { kind: 'zone'; zoneId: string } | null = null;

  constructor(options: MapViewOptions) {
    this.onZoneClick = options.onZoneClick;

    const canvas = document.createElement('div');
    canvas.className = 'map-canvas';
    options.container.appendChild(canvas);

    const sources: maplibregl.StyleSpecification['sources'] = {
      'src-surface': { type: 'geojson', data: EMPTY_FC },
      'src-water': { type: 'geojson', data: EMPTY_FC },
      'src-study-area': { type: 'geojson', data: EMPTY_FC },
      'src-lease': { type: 'geojson', data: EMPTY_FC },
      'src-tsf': { type: 'geojson', data: EMPTY_FC },
      'src-zones': { type: 'geojson', data: EMPTY_FC },
    };

    const layers: maplibregl.LayerSpecification[] = [
      {
        id: 'background',
        type: 'background',
        paint: { 'background-color': '#f4f4f0' },
      },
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
        layout: { visibility: 'visible' },
        paint: {
          'fill-color': '#F6E8C3',
          'fill-opacity': this.opacity,
          'fill-antialias': false,
        },
      },
      {
        id: 'water-fill',
        type: 'fill',
        source: 'src-water',
        paint: {
          'fill-color': LAYER_COLORS.water,
          'fill-opacity': 0.35,
        },
      },
      {
        id: 'water-outline',
        type: 'line',
        source: 'src-water',
        paint: {
          'line-color': LAYER_COLORS.water,
          'line-width': 0.8,
        },
      },
      {
        id: 'study-area-outline',
        type: 'line',
        source: 'src-study-area',
        paint: {
          'line-color': LAYER_COLORS.studyArea,
          'line-width': 1.5,
          'line-dasharray': [6, 4],
        },
      },
      {
        id: 'lease-outline',
        type: 'line',
        source: 'src-lease',
        paint: {
          'line-color': LAYER_COLORS.lease,
          'line-width': 1.5,
        },
      },
      {
        id: 'tsf-fill',
        type: 'fill',
        source: 'src-tsf',
        paint: {
          'fill-color': LAYER_COLORS.tsf,
          'fill-opacity': 0.12,
        },
      },
      {
        id: 'tsf-outline',
        type: 'line',
        source: 'src-tsf',
        paint: {
          'line-color': LAYER_COLORS.tsf,
          'line-width': 1.2,
          'line-dasharray': [2, 3],
        },
      },
      {
        id: 'zones-fill',
        type: 'fill',
        source: 'src-zones',
        paint: {
          'fill-color': ['get', '_color'],
          'fill-opacity': ['get', '_baseFillOpacity'],
        },
      },
      {
        id: 'zones-outline-mined',
        type: 'line',
        source: 'src-zones',
        filter: ['!', ['get', '_isRef']],
        paint: {
          'line-color': ['get', '_color'],
          'line-width': 1.6,
        },
      },
      {
        id: 'zones-outline-ref',
        type: 'line',
        source: 'src-zones',
        filter: ['get', '_isRef'],
        paint: {
          'line-color': ['get', '_color'],
          'line-width': 1.6,
          'line-dasharray': [4, 3],
        },
      },
    );

    this.map = new maplibregl.Map({
      container: canvas,
      style: { version: 8, sources, layers },
      center: toLngLat(MAP_DEFAULT_CENTER),
      zoom: MAP_DEFAULT_ZOOM,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
    });

    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');
    this.map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');

    this.hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
      className: 'map-hover-tooltip',
    });

    this.map.on('load', () => {
      if (!this.map.hasImage('water-hatch')) {
        this.map.addImage('water-hatch', createWaterHatchImage());
        this.map.setPaintProperty('water-fill', 'fill-pattern', 'water-hatch');
        this.map.setPaintProperty('water-fill', 'fill-opacity', 1);
      }
    });

    // Zone click & hover tooltip
    this.map.on('click', 'zones-fill', (e) => {
      const zoneId = e.features?.[0]?.properties?._zoneId;
      if (zoneId) this.onZoneClick?.(String(zoneId));
    });

    this.map.on('mousemove', 'zones-fill', (e) => {
      const name = e.features?.[0]?.properties?._zoneName;
      if (!name) return;
      this.map.getCanvas().style.cursor = 'pointer';
      this.hoverPopup.setLngLat(e.lngLat).setText(String(name)).addTo(this.map);
    });

    this.map.on('mouseleave', 'zones-fill', () => {
      this.map.getCanvas().style.cursor = '';
      this.hoverPopup.remove();
    });

    // TSF display-only hover tooltip
    this.map.on('mousemove', 'tsf-fill', (e) => {
      if (!e.features?.length) return;
      this.hoverPopup
        .setLngLat(e.lngLat)
        .setText('Tailings storage facility (display only)')
        .addTo(this.map);
    });

    this.map.on('mouseleave', 'tsf-fill', () => {
      this.hoverPopup.remove();
    });

    if (options.cornerLabel !== undefined) {
      const label = document.createElement('div');
      label.className = 'map-overlay map-corner-label num';
      options.container.appendChild(label);
      this.labelEl = label;
      this.setCornerLabel(options.cornerLabel);
    }
  }

  setCornerLabel(text: string): void {
    if (!this.labelEl) return;
    this.labelEl.textContent = text;
    this.labelEl.hidden = text === '';
  }

  setBasemap(id: BasemapId): void {
    if (id === this.basemapId) return;
    this.basemapId = id;
    for (const def of BASEMAPS) {
      const layerId = `basemap-${def.id}`;
      if (this.map.getLayer(layerId)) {
        this.map.setLayoutProperty(
          layerId,
          'visibility',
          def.id === id ? 'visible' : 'none',
        );
      }
    }
  }

  private hasSize(): boolean {
    const el = this.map.getContainer();
    return el.offsetWidth > 0 && el.offsetHeight > 0;
  }

  private applyFit(fit: { kind: 'study' } | { kind: 'zone'; zoneId: string }): void {
    if (!this.hasSize()) {
      this.pendingFit = fit;
      return;
    }
    this.pendingFit = null;

    if (fit.kind === 'study') {
      if (this.studyBounds && !this.studyBounds.isEmpty()) {
        this.map.fitBounds(this.studyBounds, { padding: 16, duration: 0 });
      }
      return;
    }

    const bounds = this.zoneBounds.get(fit.zoneId);
    if (bounds && !bounds.isEmpty()) {
      this.map.fitBounds(bounds, { padding: 32, maxZoom: 15, duration: 350 });
    }
  }

  setGeo(bundle: GeoBundle, zoneViews: ZoneView[]): void {
    this.zoneBounds.clear();

    const setData = (sourceId: string, data: unknown) => {
      const src = this.map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
      src?.setData((data as GeoJSON.GeoJSON) ?? EMPTY_FC);
    };

    setData('src-water', bundle.water);
    setData('src-study-area', bundle.studyArea);
    setData('src-lease', bundle.miningLease);
    setData('src-tsf', bundle.tsf ?? EMPTY_FC);

    const zonesFc = buildZoneFeatureCollection(bundle.zones, zoneViews);
    setData('src-zones', zonesFc);

    for (const feature of zonesFc.features) {
      const id = feature.properties?._zoneId;
      const b = computeBounds(feature);
      if (id && b) this.zoneBounds.set(String(id), b);
    }

    this.studyBounds = computeBounds(bundle.studyArea);
    this.applyFit({ kind: 'study' });
    this.applySelectionPaint();
  }

  private applySelectionPaint(): void {
    const sel = this.selectedZoneId ?? '';
    if (this.map.getLayer('zones-fill')) {
      this.map.setPaintProperty('zones-fill', 'fill-opacity', [
        'case',
        ['==', ['get', '_zoneId'], sel],
        0.35,
        ['get', '_baseFillOpacity'],
      ]);
    }
    for (const outlineId of ['zones-outline-mined', 'zones-outline-ref']) {
      if (this.map.getLayer(outlineId)) {
        this.map.setPaintProperty(outlineId, 'line-width', [
          'case',
          ['==', ['get', '_zoneId'], sel],
          3,
          1.6,
        ]);
      }
    }
  }

  setSelectedZone(zoneId: string | null): void {
    if (this.selectedZoneId === zoneId) return;
    this.selectedZoneId = zoneId;
    this.applySelectionPaint();
  }

  fitZone(zoneId: string): void {
    this.applyFit({ kind: 'zone', zoneId });
  }

  fitStudyArea(): void {
    this.applyFit({ kind: 'study' });
  }

  /** Add, replace, or remove the index raster tile layer according to the tile state. */
  setTile(tileState: TileState): void {
    const url = tileState.status === 'ready' ? tileState.tile?.urlTemplate ?? null : null;
    if (url === this.rasterUrl) return;
    this.rasterUrl = url;

    if (this.map.getLayer('index-tile')) this.map.removeLayer('index-tile');
    if (this.map.getSource('src-index-tile')) this.map.removeSource('src-index-tile');

    if (!url) return;

    this.map.addSource('src-index-tile', {
      type: 'raster',
      tiles: [url],
      tileSize: 256,
      maxzoom: 19,
      attribution: tileState.tile?.attribution ?? '',
    });

    const beforeLayer = this.map.getLayer('index-surface') ? 'index-surface' : undefined;
    this.map.addLayer(
      {
        id: 'index-tile',
        type: 'raster',
        source: 'src-index-tile',
        layout: { visibility: this.surfaceVisible ? 'visible' : 'none' },
        paint: { 'raster-opacity': this.opacity },
      },
      beforeLayer,
    );
  }

  /** Draw the classified vector index surface. */
  setSurface(state: SurfaceState): void {
    const surface = state.status === 'ready' ? state.surface : null;
    const key = surface ? `${surface.index}:${surface.year}` : null;
    if (key === this.surfaceKey) return;
    this.surfaceKey = key;

    const src = this.map.getSource('src-surface') as maplibregl.GeoJSONSource | undefined;
    if (!surface) {
      src?.setData(EMPTY_FC);
      return;
    }

    src?.setData(surface.geojson as GeoJSON.GeoJSON);
    if (this.map.getLayer('index-surface')) {
      this.map.setPaintProperty(
        'index-surface',
        'fill-color',
        buildSurfaceColorExpression(surface.classes),
      );
      this.map.setPaintProperty('index-surface', 'fill-opacity', this.opacity);
    }
  }

  setSurfaceVisible(visible: boolean): void {
    if (visible === this.surfaceVisible) return;
    this.surfaceVisible = visible;
    const vis = visible ? 'visible' : 'none';
    if (this.map.getLayer('index-surface')) {
      this.map.setLayoutProperty('index-surface', 'visibility', vis);
    }
    if (this.map.getLayer('index-tile')) {
      this.map.setLayoutProperty('index-tile', 'visibility', vis);
    }
  }

  setRasterOpacity(opacity: number): void {
    this.opacity = opacity;
    if (this.map.getLayer('index-surface')) {
      this.map.setPaintProperty('index-surface', 'fill-opacity', opacity);
    }
    if (this.map.getLayer('index-tile')) {
      this.map.setPaintProperty('index-tile', 'raster-opacity', opacity);
    }
  }

  /** Call whenever the frame changes size: panels opening, compare toggling. */
  invalidate(): void {
    this.map.resize();
    if (this.pendingFit && this.hasSize()) {
      this.applyFit(this.pendingFit);
    }
  }

  destroy(): void {
    this.hoverPopup.remove();
    this.map.remove();
    this.labelEl?.remove();
  }
}
