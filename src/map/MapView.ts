/**
 * One Leaflet map: basemap, vector layers, index raster, scale bar.
 *
 * MapView knows nothing about the store. The map region passes state in and
 * receives zone clicks back, so a second map for compare mode is just a second
 * instance of this class.
 */

import L from 'leaflet';
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM } from '../config/app';
import type { GeoBundle } from '../services/geoData';
import type { BasemapId, SurfaceState, TileState } from '../state/appState';
import type { ZoneView } from '../state/selectors';
import { createBasemapLayer } from './basemaps';
import {
  createLeaseLayer,
  createStudyAreaLayer,
  createSurfaceLayer,
  createTsfLayer,
  createWaterLayer,
  zoneStyle,
} from './layers';

export interface MapViewOptions {
  container: HTMLElement;
  onZoneClick?: (zoneId: string) => void;
  /** Short label drawn in the corner, e.g. "2019" in compare mode. */
  cornerLabel?: string;
}

const PANES: Array<[string, number]> = [
  ['rasterPane', 300],
  ['surfacePane', 320],
  ['waterPane', 350],
  ['studyAreaPane', 400],
  ['leasePane', 410],
  ['zonePane', 450],
];

export class MapView {
  readonly map: L.Map;

  private basemapLayer: L.TileLayer;
  private basemapId: BasemapId = 'light';
  private rasterLayer: L.TileLayer | null = null;
  private rasterUrl: string | null = null;
  private surfaceLayer: L.GeoJSON | null = null;
  private surfaceKey: string | null = null;
  private surfaceVisible = true;
  private opacity = 0.85;

  private zoneLayers = new Map<string, L.GeoJSON>();
  private staticLayers: L.Layer[] = [];
  private zoneBounds = new Map<string, L.LatLngBounds>();
  private studyBounds: L.LatLngBounds | null = null;
  private selectedZoneId: string | null = null;
  private zoneViews: ZoneView[] = [];

  private readonly onZoneClick?: (zoneId: string) => void;
  private readonly labelEl: HTMLElement | null = null;
  /** A fit requested before the container had a usable size. */
  private pendingFit: { kind: 'study' } | { kind: 'zone'; zoneId: string } | null = null;

  constructor(options: MapViewOptions) {
    this.onZoneClick = options.onZoneClick;

    const canvas = document.createElement('div');
    canvas.className = 'map-canvas';
    options.container.appendChild(canvas);

    this.map = L.map(canvas, {
      center: MAP_DEFAULT_CENTER,
      zoom: MAP_DEFAULT_ZOOM,
      zoomControl: true,
      keyboard: true,
      attributionControl: true,
      // Leaflet's default scroll zoom fights page scrolling on phones.
      scrollWheelZoom: 'center',
    });

    for (const [name, zIndex] of PANES) {
      this.map.createPane(name).style.zIndex = String(zIndex);
    }

    this.basemapLayer = createBasemapLayer(this.basemapId).addTo(this.map);

    // Metric scale bar only; no imperial units in a scientific context.
    L.control.scale({ metric: true, imperial: false, position: 'bottomleft' }).addTo(this.map);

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
    this.map.removeLayer(this.basemapLayer);
    this.basemapLayer = createBasemapLayer(id).addTo(this.map);
  }

  /** Draw the boundary layers. Safe to call again when zones change. */
  /**
   * Leaflet cannot fit bounds in a container with no layout size: getBoundsZoom
   * returns a nonsense zoom, the view ends up invalid, and the map then draws
   * neither tiles nor vectors. Defer the fit until invalidate() reports a real
   * size instead of poisoning the view.
   */
  private hasSize(): boolean {
    const size = this.map.getSize();
    return size.x > 0 && size.y > 0;
  }

  private applyFit(fit: { kind: 'study' } | { kind: 'zone'; zoneId: string }): void {
    if (!this.hasSize()) {
      this.pendingFit = fit;
      return;
    }
    this.pendingFit = null;

    if (fit.kind === 'study') {
      if (this.studyBounds?.isValid()) {
        this.map.fitBounds(this.studyBounds, { padding: [16, 16] });
      }
      return;
    }
    const bounds = this.zoneBounds.get(fit.zoneId);
    if (bounds?.isValid()) {
      this.map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15 });
    }
  }

  setGeo(bundle: GeoBundle, zoneViews: ZoneView[]): void {
    for (const layer of this.staticLayers) this.map.removeLayer(layer);
    for (const layer of this.zoneLayers.values()) this.map.removeLayer(layer);
    this.staticLayers = [];
    this.zoneLayers.clear();
    this.zoneBounds.clear();
    this.zoneViews = zoneViews;

    const water = createWaterLayer(bundle).addTo(this.map);
    const studyArea = createStudyAreaLayer(bundle).addTo(this.map);
    const lease = createLeaseLayer(bundle).addTo(this.map);
    this.staticLayers = [water, studyArea, lease];

    const tsf = createTsfLayer(bundle);
    if (tsf) {
      tsf.addTo(this.map);
      tsf.bindTooltip('Tailings storage facility (display only)', {
        sticky: true,
        direction: 'top',
      });
      this.staticLayers.push(tsf);
    }

    this.studyBounds = studyArea.getBounds();
    this.applyFit({ kind: 'study' });

    // Pending zones are never drawn.
    const drawn = new Map(zoneViews.filter((z) => z.drawn).map((z) => [z.id, z]));
    for (const feature of bundle.zones.features ?? []) {
      const zoneId = feature.properties?.zone_id;
      const zone = zoneId ? drawn.get(zoneId) : undefined;
      if (!zone || !zoneId) continue;

      const layer = L.geoJSON(feature, {
        pane: 'zonePane',
        style: () => zoneStyle(zone, zoneId === this.selectedZoneId),
        onEachFeature: (_f, lyr) => {
          lyr.on('click', () => this.onZoneClick?.(zoneId));
          if (lyr instanceof L.Path) {
            lyr.getElement()?.setAttribute('role', 'button');
          }
        },
      }).addTo(this.map);

      // A title gives the polygon a hover name without a Leaflet popup.
      layer.bindTooltip(zone.name, { sticky: true, direction: 'top', opacity: 0.95 });
      this.zoneLayers.set(zoneId, layer);
      this.zoneBounds.set(zoneId, layer.getBounds());
    }
  }

  setSelectedZone(zoneId: string | null): void {
    if (this.selectedZoneId === zoneId) return;
    this.selectedZoneId = zoneId;
    for (const [id, layer] of this.zoneLayers) {
      const zone = this.zoneViews.find((z) => z.id === id);
      if (zone) layer.setStyle(zoneStyle(zone, id === zoneId));
    }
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

    if (this.rasterLayer) {
      this.map.removeLayer(this.rasterLayer);
      this.rasterLayer = null;
    }
    if (!url) return;

    this.rasterLayer = L.tileLayer(url, {
      pane: 'rasterPane',
      opacity: this.opacity,
      attribution: tileState.tile?.attribution,
      maxZoom: 19,
    }).addTo(this.map);
  }

  /**
   * Draw the classified vector index surface.
   *
   * Rebuilt only when the index-year actually changes; opacity and visibility
   * are applied in place, because re-parsing a few thousand polygons on every
   * slider nudge would stutter.
   */
  setSurface(state: SurfaceState): void {
    const surface = state.status === 'ready' ? state.surface : null;
    const key = surface ? `${surface.index}:${surface.year}` : null;
    if (key === this.surfaceKey) return;
    this.surfaceKey = key;

    if (this.surfaceLayer) {
      this.map.removeLayer(this.surfaceLayer);
      this.surfaceLayer = null;
    }
    if (!surface) return;

    this.surfaceLayer = createSurfaceLayer(surface.geojson, surface.classes, this.opacity);
    if (this.surfaceVisible) this.surfaceLayer.addTo(this.map);
  }

  setSurfaceVisible(visible: boolean): void {
    if (visible === this.surfaceVisible) return;
    this.surfaceVisible = visible;
    if (!this.surfaceLayer) return;
    if (visible) this.surfaceLayer.addTo(this.map);
    else this.map.removeLayer(this.surfaceLayer);
  }

  setRasterOpacity(opacity: number): void {
    this.opacity = opacity;
    this.rasterLayer?.setOpacity(opacity);
    this.surfaceLayer?.setStyle({ fillOpacity: opacity, opacity });
  }

  /** Call whenever the frame changes size: panels opening, compare toggling. */
  invalidate(): void {
    this.map.invalidateSize({ animate: false });
    // The first real layout is also the first chance to honour a deferred fit.
    if (this.pendingFit && this.hasSize()) {
      this.applyFit(this.pendingFit);
    }
  }

  destroy(): void {
    this.map.remove();
    this.labelEl?.remove();
  }
}
