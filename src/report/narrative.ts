/**
 * Rule-based sentences for the status summary.
 *
 * Every clause is assembled from a computed value. Nothing is inferred,
 * nothing is causal: the report may say a zone is at 0.82 of its baseline and
 * rising, never that rehabilitation caused it. Where a value is missing the
 * clause is dropped rather than guessed.
 */

import type { IndexName } from '../services/IndexService';
import { formatMeanSd, formatRatio } from '../utils/format';
import { formatPValue } from './stats';
import type { StatusRow } from './snapshot';

function ratioClause(ratio: number | null, what: string): string | null {
  return ratio === null ? null : `${formatRatio(ratio)} of ${what}`;
}

/** One sentence describing where a zone stood in the status year. */
export function zoneStatusSentence(
  row: StatusRow,
  index: IndexName,
  statusYear: number,
): string {
  if (row.mean === null) {
    return `In ${statusYear}, ${row.zoneName} had no valid ${index} data, so its status cannot be assessed.`;
  }

  const value = `a mean ${index} of ${formatMeanSd(row.mean, row.sd, index)}`;

  if (row.zoneType === 'reference') {
    return `In ${statusYear}, the reference forest ${row.zoneName} had ${value}.`;
  }

  const parts = [
    ratioClause(row.baselineRatio, 'its pre-mining baseline'),
    ratioClause(row.forestRatio, 'the reference-forest level'),
  ].filter((p): p is string => p !== null);

  let sentence = `In ${statusYear}, ${row.zoneName} had ${value}`;
  if (parts.length > 0) sentence += `: ${parts.join(' and ')}`;

  if (row.rehabYear !== null && row.rehabYearNumber !== null) {
    const years = statusYear - row.rehabYear;
    const span =
      years === 0 ? 'in the first year after' : `${years} ${years === 1 ? 'year' : 'years'} after`;
    sentence += `, ${span} the inferred start of rehabilitation (${row.rehabYear})`;
  } else if (row.phase === 'not-detected') {
    sentence += ', with no sustained recovery detected yet';
  } else if (row.phase === 'baseline-period') {
    sentence += ', within the pre-mining baseline period';
  } else if (row.phase === 'disturbed') {
    sentence += ', before any inferred start of rehabilitation';
  }

  return `${sentence}.`;
}

/** An optional second sentence on the trend, only where one was computed. */
export function zoneTrendSentence(row: StatusRow, index: IndexName): string | null {
  if (row.slope === null || row.rehabYear === null) return null;

  const isLst = index === 'LST';
  const direction = isLst
    ? row.slope < 0
      ? 'cooling'
      : row.slope > 0
        ? 'warming'
        : 'flat'
    : row.slope > 0
      ? 'rising'
      : row.slope < 0
        ? 'falling'
        : 'flat';

  const decimals = isLst ? 2 : 4;
  const unit = isLst ? '°C' : index;
  const rate = `${row.slope > 0 ? '+' : ''}${row.slope.toFixed(decimals)} ${unit} per year`;

  if (!row.trend) {
    return (
      `Since ${row.rehabYear} its ${index} has been ${direction} at ${rate}, ` +
      `over ${row.trendYears} good-quality ${row.trendYears === 1 ? 'year' : 'years'}; ` +
      'too few for a trend test.'
    );
  }

  const verdict = row.trend.significant
    ? 'a monotonic trend that is unlikely to be noise'
    : 'not distinguishable from noise at the 5 % level';

  return (
    `Since ${row.rehabYear} its ${index} has been ${direction} at ${rate} ` +
    `(Mann-Kendall p = ${formatPValue(row.trend.p)}, n = ${row.trend.n}): ${verdict}.`
  );
}

/** The cover's scope line, which states the cut explicitly. */
export function scopeSentence(
  seasonLabel: string,
  statusYear: number,
  firstYear: number,
): string {
  return (
    `Status as of the ${seasonLabel} ${statusYear} dry season. ` +
    `Uses data from ${firstYear} to ${statusYear} only.`
  );
}
