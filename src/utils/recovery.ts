/**
 * Recovery ratio.
 *
 * ratio = zone mean / mean of the reference-forest means for the same year
 *
 * A ratio of 1.0 means the mined zone has reached the reference level. Nulls
 * (no valid data) are ignored in the reference average; the ratio is null when
 * the zone has no mean, when no reference mean is available, or when the
 * reference average is not positive (which would make the ratio meaningless).
 */

export function recoveryRatio(
  zoneMean: number | null | undefined,
  referenceMeans: Array<number | null | undefined>,
): number | null {
  if (zoneMean === null || zoneMean === undefined || !Number.isFinite(zoneMean)) return null;

  const valid = referenceMeans.filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v),
  );
  if (valid.length === 0) return null;

  const referenceMean = valid.reduce((sum, v) => sum + v, 0) / valid.length;
  if (!(referenceMean > 0)) return null;

  return zoneMean / referenceMean;
}
