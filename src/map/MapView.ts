/**
 * One MapLibre GL JS map: basemap, vector layers, index raster, scale bar.
 *
 * MapView knows nothing about the store. The map region passes state in and
 * receives zone clicks back, so a second map for compare mode is just a second
 * instance of this class.
 */

import { buildSurfaceColorExpression } from './layers';
import maplibregl from 'maplibre-gl';
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM } from '../config/app';
import type { GeoBundle } from '../services/geoData';
import type { BasemapId, SurfaceState, TileState } from '../state/appState';
import type { ZoneView } from '../state/selectors';

export interface MapViewOptions {
  container: HTMLElement;
  onZoneClick?: (zoneId: string) => void;
  /** Short label drawn in the corner, e.g. "2019" in compare mode. */
  cornerLabel?: string;
}

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

/** Compute a MapLibre LngLatBounds from any GeoJSON Feature or FeatureCollection. */
function computeBounds(geojson: GeoJSON.GeoJSON | null | undefined): maplibregl.LngLatBounds | null {
  if (!geojson) return null;
  const bounds = new maplibregl.LngLatBounds();
  let hasCoords = false;

  const extendCoords = (coords: unknown): void => {
    if (!Array.isArray(coords) || coords.length === 0) return;
    if (typeof coords[0] === 'number' && typeof coords[1] === 'number') {
      bounds.extend([coords[0], coords[1]]);
      hasCoords = true;
    } else {
      for (const item of coords) extendCoords(item);
    }
  };

  const walkGeometry = (geom: GeoJSON.Geometry | null | undefined): void => {
    if (!geom) return;
    if (geom.type === 'GeometryCollection') {
      for (const g of geom.geometries) walkGeometry(g);
    } else {
      extendCoords(geom.coordinates);
    }
  };

  if (geojson.type === 'FeatureCollection') {
    for (const f of geojson.features) walkGeometry(f.geometry);
  } else if (geojson.type === 'Feature') {
    walkGeometry(geojson.geometry);
  } else {
    walkGeometry(geojson);
  }

  return hasCoords ? bounds : null;
}

export class MapView {
  readonly map: maplibregl.Map;

  private loaded = false;
  private readyQueue: Array<() => void> = [];

  private basemapId: BasemapId = 'light';
  private rasterUrl: string | null = null;
  private surfaceKey: string | null = null;
  private surfaceVisible = true;
  private opacity = 0.85;

  private zoneBounds = new Map<string, maplibregl.LngLatBounds>();
  private studyBounds: maplibregl.LngLatBounds | null = null;
  private selectedZoneId: string | null = null;
  private zoneViews: ZoneView[] = [];
  private latestBundle: GeoBundle | null = null;

  private readonly onZoneClick?: (zoneId: string) => void;
  private readonly labelEl: HTMLElement | null = null;
  private readonly hoverPopup: maplibregl.Popup;
  /** A fit requested before the container had a usable size. */
  private pendingFit: { kind: 'study' } | { kind: 'zone'; zoneId: string } | null = null;

  constructor(options: MapViewOptions) {
    this.onZoneClick = options.onZoneClick;

    const canvas = document.createElement('div');
    canvas.className = 'map-canvas';
    options.container.appendChild(canvas);

    // MapLibre uses [lng, lat], the reverse of Leaflet's [lat, lng].
    const [lat, lng] = MAP_DEFAULT_CENTER;

    this.map = new maplibregl.Map({
      container: canvas,
      center: [lng, lat],
      zoom: MAP_DEFAULT_ZOOM,
      attributionControl: true,
      style: {
        version: 8,
        sources: {
          'basemap-light': {
            type: 'raster',
            tiles: [
              'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
              'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
            ],
            tileSize: 256,
            attribution: '© CARTO, © OpenStreetMap contributors',
          },
          'basemap-satellite': {
            type: 'raster',
            tiles: [
              'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            ],
            tileSize: 256,
            attribution: '© Esri (Maxar, Earthstar Geographics)',
          },
          surface: { type: 'geojson', data: EMPTY_FC },
          water: { type: 'geojson', data: EMPTY_FC },
          'study-area': { type: 'geojson', data: EMPTY_FC },
          lease: { type: 'geojson', data: EMPTY_FC },
          tsf: { type: 'geojson', data: EMPTY_FC },
          zones: { type: 'geojson', data: EMPTY_FC },
        },
        layers: [
          // 1. Basemaps
          {
            id: 'basemap-light-layer',
            type: 'raster',
            source: 'basemap-light',
            layout: { visibility: 'visible' },
          },
          {
            id: 'basemap-satellite-layer',
            type: 'raster',
            source: 'basemap-satellite',
            layout: { visibility: 'none' },
          },
          // 2. Classified vector index surface (raster tile layer inserts directly before this)
          {
            id: 'surface-fill',
            type: 'fill',
            source: 'surface',
            layout: { visibility: 'visible' },
            paint: {
              'fill-color': ['coalesce', ['get', 'color'], '#2c7fb8'],
              'fill-opacity': this.opacity,
            },
          },
          // 3. Static reference layers (matches original PANES z-order)
          {
            id: 'water-fill',
            type: 'fill',
            source: 'water',
            paint: {
              'fill-color': '#9ecae1',
              'fill-opacity': 0.55,
            },
          },
          {
            id: 'study-area-line',
            type: 'line',
            source: 'study-area',
            paint: {
              'line-color': '#475569',
              'line-width': 1.5,
              'line-dasharray': [4, 3],
            },
          },
          {
            id: 'lease-line',
            type: 'line',
            source: 'lease',
            paint: {
              'line-color': '#1e293b',
              'line-width': 2,
            },
          },
          {
            id: 'tsf-fill',
            type: 'fill',
            source: 'tsf',
            paint: {
              'fill-color': '#94a3b8',
              'fill-opacity': 0.35,
            },
          },
          {
            id: 'tsf-line',
            type: 'line',
            source: 'tsf',
            paint: {
              'line-color': '#64748b',
              'line-width': 1.5,
              'line-dasharray': [2, 2],
            },
          },
          // 4. Interactive zone polygons
          {
            id: 'zones-fill',
            type: 'fill',
            source: 'zones',
            paint: {
              'fill-color': ['coalesce', ['get', '_color'], '#16a34a'],
              'fill-opacity': ['case', ['==', ['get', '_selected'], true], 0.28, 0.12],
            },
          },
          {
            id: 'zones-line',
            type: 'line',
            source: 'zones',
            paint: {
              'line-color': ['coalesce', ['get', '_color'], '#16a34a'],
              'line-width': ['case', ['==', ['get', '_selected'], true], 3, 1.8],
            },
          },
        ],
      },
    });

    // Zoom controls (top-left) and metric-only scale bar (bottom-left).
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    this.hoverPopup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 10,
    });

    this.map.on('load', () => {
      this.loaded = true;
      this.bindInteractions();
      for (const fn of this.readyQueue) fn();
      this.readyQueue = [];
    });

    if (options.cornerLabel !== undefined) {
      const label = document.createElement('div');
      label.className = 'map-overlay map-corner-label num';
      options.container.appendChild(label);
      this.labelEl = label;
      this.setCornerLabel(options.cornerLabel);
    }
  }

  private whenReady(fn: () => void): void {
    if (this.loaded) fn();
    else this.readyQueue.push(fn);
  }

  private bindInteractions(): void {
    // Zone click & hover tooltip
    this.map.on('click', 'zones-fill', (e) => {
      const zoneId = e.features?.[0]?.properties?.zone_id;
      if (typeof zoneId === 'string') {
        this.onZoneClick?.(zoneId);
      }
    });

    this.map.on('mousemove', 'zones-fill', (e) => {
      this.map.getCanvas().style.cursor = 'pointer';
      const name = e.features?.[0]?.properties?._name;
      if (name) {
        this.hoverPopup.setLngLat(e.lngLat).setText(String(name)).addTo(this.map);
      }
    });

    this.map.on('mouseleave', 'zones-fill', () => {
      this.map.getCanvas().style.cursor = '';
      this.hoverPopup.remove();
    });

    // TSF hover tooltip (display only)
    this.map.on('mousemove', 'tsf-fill', (e) => {
      this.hoverPopup
        .setLngLat(e.lngLat)
        .setText('Tailings storage facility (display only)')
        .addTo(this.map);
    });

    this.map.on('mouseleave', 'tsf-fill', () => {
      this.hoverPopup.remove();
    });
  }

  setCornerLabel(text: string): void {
    if (!this.labelEl) return;
    this.labelEl.textContent = text;
    this.labelEl.hidden = text === '';
  }

  setBasemap(id: BasemapId): void {
    if (id === this.basemapId) return;
    this.basemapId = id;
    const isLight = id === 'light';
    this.whenReady(() => {
      this.map.setLayoutProperty('basemap-light-layer', 'visibility', isLight ? 'visible' : 'none');
      this.map.setLayoutProperty('basemap-satellite-layer', 'visibility', isLight ? 'none' : 'visible');
    });
  }

  private hasSize(): boolean {
    const rect = this.map.getContainer().getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  private applyFit(fit: { kind: 'study' } | { kind: 'zone'; zoneId: string }): void {
    if (!this.hasSize()) {
      this.pendingFit = fit;
      return;
    }
    this.pendingFit = null;

    if (fit.kind === 'study') {
      if (this.studyBounds) {
        this.map.fitBounds(this.studyBounds, { padding: 16, duration: 0 });
      }
      return;
    }
    const bounds = this.zoneBounds.get(fit.zoneId);
    if (bounds) {
      this.map.fitBounds(bounds, { padding: 32, maxZoom: 15, duration: 300 });
    }
  }

  private buildZonesFeatureCollection(): GeoJSON.FeatureCollection {
    if (!this.latestBundle) return EMPTY_FC;
    const drawn = new Map(this.zoneViews.filter((z) => z.drawn).map((z) => [z.id, z]));
    const features: GeoJSON.Feature[] = [];

    for (const feature of this.latestBundle.zones.features ?? []) {
      const zoneId = feature.properties?.zone_id;
      const zone = zoneId ? drawn.get(zoneId) : undefined;
      if (!zone || !zoneId) continue;

      const bounds = computeBounds(feature);
      if (bounds) this.zoneBounds.set(zoneId, bounds);

      features.push({
        ...feature,
        properties: {
          ...feature.properties,
          _name: zone.name,
          _color: (zone as { color?: string }).color ?? '#16a34a',
          _selected: zoneId === this.selectedZoneId,
        },
      });
    }

    return { type: 'FeatureCollection', features };
  }

  setGeo(bundle: GeoBundle, zoneViews: ZoneView[]): void {
    this.latestBundle = bundle;
    this.zoneViews = zoneViews;
    this.zoneBounds.clear();

    const bundleAny = bundle as Record<string, GeoJSON.GeoJSON | undefined>;
    this.studyBounds = computeBounds(bundleAny.studyArea ?? bundle.zones);
    const zonesFc = this.buildZonesFeatureCollection();

    this.whenReady(() => {
      const setSource = (id: string, data: GeoJSON.GeoJSON | undefined) => {
        const src = this.map.getSource(id) as maplibregl.GeoJSONSource | undefined;
        src?.setData(data ?? EMPTY_FC);
      };

      setSource('water', bundleAny.water);
      setSource('study-area', bundleAny.studyArea);
      setSource('lease', bundleAny.lease);
      setSource('tsf', bundleAny.tsf);
      setSource('zones', zonesFc);
      this.applyFit({ kind: 'study' });
    });
  }

  setSelectedZone(zoneId: string | null): void {
    if (this.selectedZoneId === zoneId) return;
    this.selectedZoneId = zoneId;
    const zonesFc = this.buildZonesFeatureCollection();
    this.whenReady(() => {
      const src = this.map.getSource('zones') as maplibregl.GeoJSONSource | undefined;
      src?.setData(zonesFc);
    });
  }

  fitZone(zoneId: string): void {
    this.applyFit({ kind: 'zone', zoneId });
  }

  fitStudyArea(): void {
    this.applyFit({ kind: 'study' });
  }

  /** Add, replace or remove the index raster according to the tile state. */
  setTile(tileState: TileState): void {
    const url = tileState.status === 'ready' ? tileState.tile?.urlTemplate ?? null : null;
    if (url === this.rasterUrl) return;
    this.rasterUrl = url;

    this.whenReady(() => {
      if (this.map.getLayer('index-raster-layer')) {
        this.map.removeLayer('index-raster-layer');
      }
      if (this.map.getSource('index-raster')) {
        this.map.removeSource('index-raster');
      }
      if (!url) return;

      this.map.addSource('index-raster', {
        type: 'raster',
        tiles: [url],
        tileSize: 256,
        attribution: tileState.tile?.attribution,
        maxzoom: 19,
      });

      // Insert right below the vector surface layer
      this.map.addLayer(
        {
          id: 'index-raster-layer',
          type: 'raster',
          source: 'index-raster',
          paint: { 'raster-opacity': this.opacity },
        },
        'surface-fill',
      );
    });
  }

  /**
   * Draw the classified vector index surface.
   */
  /**
   * Draw the classified vector index surface (NDVI, SAVI, or LST).
   * Clears and hides the layer when CHIRPS is active or no surface is available.
   */
  setSurface(state: SurfaceState): void {
    const surface = state.status === 'ready' ? state.surface : null;
    const key = surface ? `${surface.index}:${surface.year}` : null;
    if (key === this.surfaceKey) return;
    this.surfaceKey = key;

    this.whenReady(() => {
      const src = this.map.getSource('surface') as maplibregl.GeoJSONSource | undefined;

      if (!surface || surface.index === 'CHIRPS') {
        src?.setData(EMPTY_FC);
        this.map.setLayoutProperty('surface-fill', 'visibility', 'none');
        return;
      }

      src?.setData(surface.geojson as GeoJSON.GeoJSON);

      const fillColor = buildSurfaceColorExpression(surface.index, surface.classes);
      this.map.setPaintProperty('surface-fill', 'fill-color', fillColor);
      this.map.setLayoutProperty(
        'surface-fill',
        'visibility',
        this.surfaceVisible ? 'visible' : 'none',
      );
      this.map.setPaintProperty('surface-fill', 'fill-opacity', this.opacity);
    });
  }

      src?.setData(surface.geojson);

      // Build a MapLibre match expression from surface.classes if present
      const classes = surface.classes as Array<{ value?: number; class?: number; color: string }> | undefined;
      if (Array.isArray(classes) && classes.length > 0) {
        const matchExpr: unknown[] = ['match', ['get', 'class']];
        for (let i = 0; i < classes.length; i++) {
          const c = classes[i];
          matchExpr.push(c.class ?? c.value ?? i, c.color);
        }
        matchExpr.push('#2c7fb8');
        this.map.setPaintProperty('surface-fill', 'fill-color', matchExpr as maplibregl.ExpressionSpecification);
      }

      this.map.setLayoutProperty('surface-fill', 'visibility', this.surfaceVisible ? 'visible' : 'none');
      this.map.setPaintProperty('surface-fill', 'fill-opacity', this.opacity);
    });
  }

  setSurfaceVisible(visible: boolean): void {
    if (visible === this.surfaceVisible) return;
    this.surfaceVisible = visible;
    this.whenReady(() => {
      this.map.setLayoutProperty('surface-fill', 'visibility', visible ? 'visible' : 'none');
    });
  }

  setRasterOpacity(opacity: number): void {
    this.opacity = opacity;
    this.whenReady(() => {
      if (this.map.getLayer('index-raster-layer')) {
        this.map.setPaintProperty('index-raster-layer', 'raster-opacity', opacity);
      }
      this.map.setPaintProperty('surface-fill', 'fill-opacity', opacity);
    });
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
