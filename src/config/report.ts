/**
 * Report configuration: the thresholds and labels the reports are built from.
 *
 * The recovery classes are a convention of this app, not an established
 * standard. They live here so the report can print the thresholds it used, and
 * so changing them changes the report and its footnote together.
 */

export interface RecoveryClass {
  id: string;
  label: string;
  /** Inclusive lower bound of the baseline ratio; null means open-ended. */
  min: number | null;
  /** Exclusive upper bound; null means open-ended. */
  max: number | null;
}

export const RECOVERY_CLASSES: RecoveryClass[] = [
  { id: 'early', label: 'Early', min: null, max: 0.5 },
  { id: 'partial', label: 'Partial', min: 0.5, max: 0.8 },
  { id: 'near', label: 'Near baseline', min: 0.8, max: 1.0 },
  { id: 'at-or-above', label: 'At or above baseline', min: 1.0, max: null },
];

export const RECOVERY_CLASS_NOTE =
  'Classes are a convention of this app, not an established standard.';

/** Which class a baseline ratio falls in. Null when there is no finite ratio. */
export function recoveryClassFor(ratio: number | null | undefined): RecoveryClass | null {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return null;
  return (
    RECOVERY_CLASSES.find(
      (c) => (c.min === null || ratio >= c.min) && (c.max === null || ratio < c.max),
    ) ?? null
  );
}

/** Human-readable threshold list, printed under the status table. */
export function recoveryClassLegend(): string {
  return RECOVERY_CLASSES.map((c) => {
    if (c.min === null) return `${c.label}: below ${c.max?.toFixed(2)}`;
    if (c.max === null) return `${c.label}: ${c.min.toFixed(2)} and above`;
    return `${c.label}: ${c.min.toFixed(2)} to < ${c.max.toFixed(2)}`;
  }).join(' · ');
}

/** Fewer good-quality years than this and no trend test is reported. */
export const MIN_YEARS_FOR_TREND = 4;

export type ReportType = 'status' | 'change';

export const REPORT_TYPES: Array<{ id: ReportType; label: string; summary: string }> = [
  {
    id: 'status',
    label: 'Recovery status at a point in time',
    summary: 'Where each zone stood in one year, using only data up to that year.',
  },
  {
    id: 'change',
    label: 'Change between two years',
    summary: 'What changed between a baseline year and a later year.',
  },
];

export const REPORT_SECTIONS = [
  { id: 'summary', label: 'Status summary', default: true },
  { id: 'table', label: 'Status table', default: true },
  { id: 'figures', label: 'Figures', default: true },
  { id: 'quality', label: 'Data quality', default: true },
  { id: 'methods', label: 'Methods, limitations and sources', default: true },
] as const;

export type ReportSectionId = (typeof REPORT_SECTIONS)[number]['id'];
