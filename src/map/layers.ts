/**
 * Vector layer styling & helpers for MapLibre GL JS:
 * study area, mining lease, zones, water mask, and classified index surface.
 */

import type { ExpressionSpecification } from 'maplibre-gl';
import type { SurfaceClass } from '../services/IndexService';
import type { ZoneCollection } from '../services/geoData';
import type { ZoneView } from '../state/selectors';

export const LAYER_COLORS = {
  studyArea: '#3D3D38',
  lease: '#1A1A1A',
  tsf: '#5F5F5A',
  water: '#7A9BB5',
} as const;

/** Build a MapLibre match expression mapping each surface class integer `c` to its hex color. */
export function buildSurfaceColorExpression(
  classes: SurfaceClass[],
): ExpressionSpecification | string {
  if (classes.length === 0) return '#F6E8C3';
  const expr: unknown[] = ['match', ['to-number', ['get', 'c'], 0]];
  for (const cls of classes) {
    expr.push(cls.c, cls.color);
  }
  expr.push('#F6E8C3');
  return expr as ExpressionSpecification;
}

/** Normalize zone features with display properties driven by ZoneView state. */
export function buildZoneFeatureCollection(
  zones: ZoneCollection,
  zoneViews: ZoneView[],
): GeoJSON.FeatureCollection {
  const drawn = new Map(zoneViews.filter((z) => z.drawn).map((z) => [z.id, z]));
  const features: GeoJSON.Feature[] = [];

  for (const feature of zones.features ?? []) {
    const zoneId = feature.properties?.zone_id;
    const zone = zoneId ? drawn.get(zoneId) : undefined;
    if (!zone || !zoneId) continue;

    features.push({
      type: 'Feature',
      geometry: feature.geometry,
      properties: {
        ...feature.properties,
        _zoneId: zoneId,
        _zoneName: zone.name,
        _color: zone.color,
        _isRef: zone.type === 'reference',
        _baseFillOpacity: zone.type === 'mined' ? 0.22 : 0.16,
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

/** Only zones declared available AND present in the GeoJSON are drawn. */
export function drawableZoneFeatures(zones: ZoneCollection, drawnIds: Set<string>) {
  return (zones.features ?? []).filter((feature) =>
    drawnIds.has(feature.properties?.zone_id ?? ''),
  );
}
