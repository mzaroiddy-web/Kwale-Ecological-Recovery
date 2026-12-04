/**
 * Loads the WGS84 GeoJSON files shipped in /public/data.
 *
 * These are static assets served by Vite, not API calls: the boundaries are
 * fixed study inputs, while the index statistics come from the API.
 */

import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { DATA_FILES } from '../config/app';
import { IndexServiceError } from './IndexService';
import type { ZoneFeatureInfo } from '../state/appState';

export interface ZoneProperties {
  zone_id: string;
  name: string;
  type: 'mined' | 'reference';
  rehab_year: number | null;
  area_ha: number | null;
}

export type ZoneFeature = Feature<Geometry, ZoneProperties>;
export type ZoneCollection = FeatureCollection<Geometry, ZoneProperties>;
export type PlainCollection = FeatureCollection<Geometry, Record<string, unknown>>;

export interface GeoBundle {
  studyArea: PlainCollection;
  miningLease: PlainCollection;
  zones: ZoneCollection;
  water: PlainCollection;
  /** Tailings storage facility: drawn for context, never analysed. */
  tsf: PlainCollection | null;
  /** Kenya and Kwale outlines, used only by the report's locator inset. */
  locator: PlainCollection | null;
}

function assetUrl(path: string): string {
  const base = (import.meta.env?.BASE_URL ?? '/').replace(/\/+$/, '');
  const clean = path.replace(/^\/+/, '');
  return `${base}/${clean}`;
}

function toOptionalNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

async function loadCollection<T>(path: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(assetUrl(path));
  } catch (err) {
    throw new IndexServiceError(
      'GEOJSON_FETCH_FAILED',
      `Could not load ${path}: ${err instanceof Error ? err.message : 'network error'}`,
    );
  }
  if (!response.ok) {
    throw new IndexServiceError(
      'GEOJSON_NOT_FOUND',
      `Could not load ${path}: HTTP ${response.status}`,
      response.status,
    );
  }
  return (await response.json()) as T;
}

export async function loadGeoBundle(): Promise<GeoBundle> {
  const [studyArea, miningLease, zones, water, tsf, locator] = await Promise.all([
    loadCollection<PlainCollection>(DATA_FILES.studyArea),
    loadCollection<PlainCollection>(DATA_FILES.miningLease),
    loadCollection<ZoneCollection>(DATA_FILES.zones),
    loadCollection<PlainCollection>(DATA_FILES.water),
    // Display-only: a missing TSF file must not stop the map from drawing.
    loadCollection<PlainCollection>(DATA_FILES.tsf).catch(() => null),
    loadCollection<PlainCollection>(DATA_FILES.locator).catch(() => null),
  ]);
  return { studyArea, miningLease, zones, water, tsf, locator };
}

/** Zone attributes from the GeoJSON, in the shape the store keeps. */
export function zoneInfoFromCollection(zones: ZoneCollection): ZoneFeatureInfo[] {
  return (zones.features ?? [])
    .filter((feature) => Boolean(feature.properties?.zone_id))
    .map((feature) => {
      const props = feature.properties;
      return {
        zoneId: props.zone_id,
        name: props.name ?? props.zone_id,
        type: props.type === 'reference' ? 'reference' : 'mined',
        rehabYear: toOptionalNumber(props.rehab_year),
        areaHa: toOptionalNumber(props.area_ha),
      } satisfies ZoneFeatureInfo;
    });
}
