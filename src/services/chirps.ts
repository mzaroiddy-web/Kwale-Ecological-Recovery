export interface ChirpsRow {
  year: number;
  rainfallMm: number;
  climMm: number;
  anomalyPct: number;
  regime: string;
}

export interface ChirpsData {
  baselineYears: [number, number];
  rows: ChirpsRow[];
}

export async function loadChirpsData(basePath = 'data/chirps.json'): Promise<ChirpsData> {
  const res = await fetch(basePath);
  if (!res.ok) throw new Error(`Failed to load ${basePath}: HTTP ${res.status}`);
  return res.json();
}

export function getChirpsForYear(data: ChirpsData | null, year: number): ChirpsRow | null {
  return data?.rows.find((r) => r.year === year) ?? null;
}
