import type { Feature, FeatureCollection } from 'geojson';
import type { ExpressionSpecification } from 'maplibre-gl';
import { paletteFor } from '../config/palette';
import type { IndexName, SurfaceClass } from '../services/IndexService';
import type { ZoneCollection } from '../services/geoData';
import type { ZoneView } from '../state/selectors';

export const LAYER_COLORS = {
  studyArea: '#3D3D38',
  lease: '#1A1A1A',
  tsf: '#5F5F5A',
  water: '#7A9BB5',
} as const;

export function buildSurfaceColorExpression(
  classes: SurfaceClass[],
  index?: IndexName,
): ExpressionSpecification | string {
  const seen = new Set<number>();
  const expr: unknown[] = ['match', ['to-number', ['get', 'c'], 0]];

  if (classes.length > 0) {
    for (const cls of classes) {
      if (!Number.isFinite(cls.c) || seen.has(cls.c)) continue;
      seen.add(cls.c);
      expr.push(cls.c, cls.color);
    }
  } else if (index) {
    const pal = paletteFor(index);
    pal.forEach((color, i) => {
      seen.add(i);
      expr.push(i, color);
    });
  }

  if (seen.size === 0) return '#F6E8C3';
  expr.push('#F6E8C3');
  return expr as ExpressionSpecification;
}

export function buildZoneFeatureCollection(
  zones: ZoneCollection,
  zoneViews: ZoneView[],
): FeatureCollection {
  const drawn = new Map(zoneViews.filter((z) => z.drawn).map((z) => [z.id, z]));
  const features: Feature[] = [];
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

export function drawableZoneFeatures(zones: ZoneCollection, drawnIds: Set<string>) {
  return (zones.features ?? []).filter((f) => drawnIds.has(f.properties?.zone_id ?? ''));
}
