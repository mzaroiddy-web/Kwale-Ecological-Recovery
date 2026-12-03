/**
 * Zone registry.
 *
 * All seven analysis zones are declared here and all seven boundaries have been
 * delivered. `available: false` would list a zone as "boundary pending", greyed
 * out, never drawn and never charted; the machinery is kept because further
 * blocks may be added later.
 *
 * To add a zone: append its feature to public/data/zones.geojson using the same
 * `zone_id`, then add it here with `available: true`. The engine reads the same
 * file, so the statistics follow automatically.
 *
 * `zone_id` values are stable: they key the engine's zonal statistics and the
 * front end's lookups, and would key an Earth Engine table asset if one were
 * uploaded later.
 */

export type ZoneType = 'mined' | 'reference';

export interface ZoneConfig {
  /** Stable identifier, shared with zones.geojson, the engine and the API. */
  id: string;
  name: string;
  type: ZoneType;
  /** Okabe-Ito colour; warm hues for mined blocks, green/blue for reference forest. */
  color: string;
  /** Boundary present in zones.geojson? */
  available: boolean;
  /**
   * Rehabilitation year, where it is documented. Null means unknown: the engine
   * infers one from the imagery instead (meta.rehabYearInferred) and the UI
   * labels it "≈ YEAR (inferred)".
   */
  rehabYear: number | null;
  /** Nominal area, used only before a polygon exists. */
  nominalAreaHa: number | null;
}

export const ZONES: ZoneConfig[] = [
  {
    id: 'central_dune',
    name: 'Central Dune',
    type: 'mined',
    color: '#D55E00', // vermillion
    available: true,
    rehabYear: null,
    nominalAreaHa: 171.9,
  },
  {
    id: 'south_dune',
    name: 'South Dune',
    type: 'mined',
    color: '#E69F00', // orange
    available: true,
    rehabYear: null,
    nominalAreaHa: 386.4,
  },
  {
    id: 'south_dune_west',
    name: 'South Dune (western block)',
    type: 'mined',
    color: '#000000', // Okabe-Ito black: the fifth mined hue, distinct from the warm set
    available: true,
    rehabYear: null,
    nominalAreaHa: 50.2,
  },
  {
    id: 'bumamani',
    name: 'Bumamani',
    type: 'mined',
    color: '#CC79A7', // reddish purple
    available: true,
    rehabYear: null,
    nominalAreaHa: 36.6,
  },
  {
    id: 'north_dune',
    name: 'North Dune',
    type: 'mined',
    color: '#F0E442', // yellow
    available: true,
    rehabYear: null,
    nominalAreaHa: 49.9,
  },
  {
    id: 'gongoni_forest',
    name: 'Gongoni Forest Reserve',
    type: 'reference',
    color: '#009E73', // bluish green
    available: true,
    rehabYear: null,
    nominalAreaHa: 771.5,
  },
  {
    id: 'buda_forest',
    name: 'Buda (Mafisini) Forest',
    type: 'reference',
    color: '#0072B2', // blue
    available: true,
    rehabYear: null,
    nominalAreaHa: 745.7,
  },
];

const BY_ID = new Map(ZONES.map((z) => [z.id, z]));

export function zoneConfig(id: string): ZoneConfig | undefined {
  return BY_ID.get(id);
}

export function zoneColor(id: string): string {
  return BY_ID.get(id)?.color ?? '#5F5F5A';
}

export function zoneName(id: string): string {
  return BY_ID.get(id)?.name ?? id;
}

export function availableZones(): ZoneConfig[] {
  return ZONES.filter((z) => z.available);
}

export function availableZoneIds(): string[] {
  return availableZones().map((z) => z.id);
}

export function referenceZoneIds(): string[] {
  return availableZones().filter((z) => z.type === 'reference').map((z) => z.id);
}

export function minedZoneIds(): string[] {
  return availableZones().filter((z) => z.type === 'mined').map((z) => z.id);
}

export const ZONE_TYPE_LABEL: Record<ZoneType, string> = {
  mined: 'Mined',
  reference: 'Reference',
};
