import { describe, expect, it } from 'vitest';
import {
  buildMapSubtitle,
  buildMapTitle,
  indexPart,
  locationPart,
  timePart,
  type TitleZone,
} from '../report';

const central: TitleZone = { id: 'central_dune', name: 'Central Dune', type: 'mined' };
const south: TitleZone = { id: 'south_dune', name: 'South Dune', type: 'mined' };
const north: TitleZone = { id: 'north_dune', name: 'North Dune', type: 'mined' };
const gongoni: TitleZone = {
  id: 'gongoni_forest',
  name: 'Gongoni Forest Reserve',
  type: 'reference',
};
const buda: TitleZone = { id: 'buda_forest', name: 'Buda (Mafisini) Forest', type: 'reference' };
const ALL = [central, south, north, gongoni, buda];

describe('location part', () => {
  it('names a single zone', () => {
    expect(locationPart([central], ALL)).toBe('Central Dune');
  });

  it('counts several mined zones', () => {
    expect(locationPart([central, south, north], ALL)).toBe('Mined dunes (3)');
  });

  it('names both kinds when forests are included', () => {
    expect(locationPart([central, gongoni], ALL)).toBe('Mined dunes and reference forests');
  });

  it('calls the full selection the mining area', () => {
    expect(locationPart(ALL, ALL)).toBe('Kwale mineral sands mining area');
  });

  it('calls an empty selection the mining area', () => {
    expect(locationPart([], ALL)).toBe('Kwale mineral sands mining area');
  });

  it('handles a reference-only selection', () => {
    expect(locationPart([gongoni, buda], ALL)).toBe('Reference forests (2)');
  });
});

describe('index part', () => {
  it('names one index', () => {
    expect(indexPart(['NDVI'])).toBe('NDVI');
  });

  it('joins two with "and"', () => {
    expect(indexPart(['NDVI', 'SAVI'])).toBe('NDVI and SAVI');
  });

  it('de-duplicates', () => {
    expect(indexPart(['NDVI', 'NDVI'])).toBe('NDVI');
  });
});

describe('time part', () => {
  const base = { zones: [central], allZones: ALL, indices: ['NDVI'] };

  it('describes a single year with its season', () => {
    expect(timePart({ ...base, mode: 'single', year: 2025 })).toBe(
      'dry season (Jan–Mar) 2025',
    );
  });

  it('joins two years', () => {
    expect(timePart({ ...base, mode: 'two-year', yearA: 2005, yearB: 2025 })).toBe(
      '2005 and 2025',
    );
  });

  it('labels a status year', () => {
    expect(timePart({ ...base, mode: 'status', year: 2024 })).toBe('Recovery status, 2024');
  });
});

describe('the worked examples from the brief', () => {
  it('NDVI, Central Dune: dry season (Jan-Mar) 2025', () => {
    expect(
      buildMapTitle({
        zones: [central],
        allZones: ALL,
        indices: ['NDVI'],
        mode: 'single',
        year: 2025,
      }),
    ).toBe('NDVI, Central Dune: dry season (Jan–Mar) 2025');
  });

  it('SAVI, Mined dunes and reference forests: 2005 and 2025', () => {
    expect(
      buildMapTitle({
        zones: [central, gongoni],
        allZones: ALL,
        indices: ['SAVI'],
        mode: 'two-year',
        yearA: 2005,
        yearB: 2025,
      }),
    ).toBe('SAVI, Mined dunes and reference forests: 2005 and 2025');
  });

  it('Recovery status, Kwale mineral sands mining area: NDVI, 2024', () => {
    expect(
      buildMapTitle({
        zones: ALL,
        allZones: ALL,
        indices: ['NDVI'],
        mode: 'status',
        year: 2024,
      }),
    ).toBe('Recovery status, Kwale mineral sands mining area: NDVI, 2024');
  });
});

describe('subtitle', () => {
  const base = { allZones: ALL, indices: ['NDVI'], mode: 'single' as const, year: 2025 };

  it('always names the region', () => {
    expect(buildMapSubtitle({ ...base, zones: [central] })[0]).toBe('Kwale County, Kenya');
  });

  it('lists the zones behind a counted title', () => {
    const [first] = buildMapSubtitle({ ...base, zones: [central, south, north] });
    expect(first).toBe('Central Dune, South Dune, North Dune. Kwale County, Kenya');
  });

  it('adds a line for a low-quality year', () => {
    const lines = buildMapSubtitle({ ...base, zones: [central], lowQualityValidPercent: 62.4 });
    expect(lines[1]).toBe('Low data quality year: 62.4% clear pixels.');
  });

  it('omits the warning for a clean year', () => {
    expect(buildMapSubtitle({ ...base, zones: [central] })).toHaveLength(1);
    expect(
      buildMapSubtitle({ ...base, zones: [central], lowQualityValidPercent: null }),
    ).toHaveLength(1);
  });
});
