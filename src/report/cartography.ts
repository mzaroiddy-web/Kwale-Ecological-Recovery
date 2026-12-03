/**
 * Cartographic helpers for the report map: extent fitting, scale bars and
 * degree/minute labels.
 *
 * Pure and DOM-free, because these are the parts that are wrong in a way a
 * reader would notice — a scale bar that lies is worse than no scale bar — so
 * they are unit-tested against known distances.
 */

export interface LngLatBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Mean Earth radius used by Web Mercator (EPSG:3857). */
export const EARTH_RADIUS_M = 6_378_137;

export function mercatorX(lng: number): number {
  return (lng * Math.PI) / 180;
}

export function mercatorY(lat: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, lat));
  return Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360));
}

/** Union of several bounds. */
export function unionBounds(list: LngLatBounds[]): LngLatBounds | null {
  if (list.length === 0) return null;
  return list.reduce((a, b) => ({
    west: Math.min(a.west, b.west),
    south: Math.min(a.south, b.south),
    east: Math.max(a.east, b.east),
    north: Math.max(a.north, b.north),
  }));
}

/**
 * Grow bounds by a fraction of their own size on every side.
 *
 * A margin of 0.1 means 10 % of the width added left and right, and 10 % of
 * the height top and bottom, so the selection never touches the neat line.
 */
export function padBounds(bounds: LngLatBounds, margin: number): LngLatBounds {
  const width = bounds.east - bounds.west;
  const height = bounds.north - bounds.south;
  // A single point has no size to scale, so fall back to a small fixed pad.
  const padX = width > 0 ? width * margin : 0.01;
  const padY = height > 0 ? height * margin : 0.01;
  return {
    west: bounds.west - padX,
    east: bounds.east + padX,
    south: bounds.south - padY,
    north: bounds.north + padY,
  };
}

/**
 * Make bounds match a target aspect ratio by growing the short axis, so two
 * map panels can share one extent and one scale without distortion.
 */
export function fitAspect(
  bounds: LngLatBounds,
  targetAspect: number,
): LngLatBounds {
  const x0 = mercatorX(bounds.west);
  const x1 = mercatorX(bounds.east);
  const y0 = mercatorY(bounds.south);
  const y1 = mercatorY(bounds.north);

  const spanX = x1 - x0;
  const spanY = y1 - y0;
  if (spanX <= 0 || spanY <= 0) return bounds;

  const aspect = spanX / spanY;
  if (Math.abs(aspect - targetAspect) < 1e-9) return bounds;

  if (aspect < targetAspect) {
    // Too tall: widen in longitude.
    const wanted = spanY * targetAspect;
    const extra = (wanted - spanX) / 2;
    const degrees = (extra * 180) / Math.PI;
    return { ...bounds, west: bounds.west - degrees, east: bounds.east + degrees };
  }

  // Too wide: grow in latitude. Mercator y is non-linear, so invert it.
  const wanted = spanX / targetAspect;
  const extra = (wanted - spanY) / 2;
  const invert = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;
  return { ...bounds, south: invert(y0 - extra), north: invert(y1 + extra) };
}

/**
 * Ground metres per pixel at the centre of a Web Mercator map.
 *
 * Mercator exaggerates distance away from the equator, so a bar measured in
 * projected units is too long on the ground; the cosine of the centre
 * latitude corrects it. At Kwale (~4.4°S) that is only 0.3 %, but the
 * correction is what makes the bar true rather than nearly true.
 */
export function groundMetresPerPixel(
  bounds: LngLatBounds,
  pixelWidth: number,
): number {
  const spanXRadians = mercatorX(bounds.east) - mercatorX(bounds.west);
  const projectedMetres = spanXRadians * EARTH_RADIUS_M;
  const centreLat = (bounds.north + bounds.south) / 2;
  const groundMetres = projectedMetres * Math.cos((centreLat * Math.PI) / 180);
  return groundMetres / pixelWidth;
}

/** Candidate scale-bar lengths, in metres. */
export const SCALE_BAR_STEPS = [500, 1000, 2000, 5000];

export interface ScaleBar {
  /** Total bar length in metres. */
  metres: number;
  /** Total bar length in pixels. */
  pixels: number;
  /** Alternating black/white segments. */
  segments: number;
  label: string;
}

/**
 * Choose a round bar about a fifth of the map width.
 *
 * The brief asks for 0.5, 1, 2 or 5 km at 20–25 % of the width; where the map
 * is far outside that range the nearest step is still used, so the bar stays
 * a round number rather than becoming exact and unreadable.
 */
export function chooseScaleBar(
  bounds: LngLatBounds,
  pixelWidth: number,
  targetFraction = 0.22,
  steps: number[] = SCALE_BAR_STEPS,
): ScaleBar {
  const metresPerPixel = groundMetresPerPixel(bounds, pixelWidth);
  const wanted = metresPerPixel * pixelWidth * targetFraction;

  const metres = steps.reduce((best, step) =>
    Math.abs(step - wanted) < Math.abs(best - wanted) ? step : best,
  );

  return {
    metres,
    pixels: metres / metresPerPixel,
    segments: 4,
    label: metres >= 1000 ? `${metres / 1000} km` : `${metres} m`,
  };
}

/** Ground distance in metres across the full width of the bounds. */
export function groundWidthMetres(bounds: LngLatBounds): number {
  return groundMetresPerPixel(bounds, 1);
}

/**
 * Degrees and minutes, with a hemisphere letter: 4°24′S, 39°27′E.
 */
export function formatDegreesMinutes(value: number, axis: 'lat' | 'lng'): string {
  const hemisphere =
    axis === 'lat' ? (value < 0 ? 'S' : 'N') : value < 0 ? 'W' : 'E';
  const absolute = Math.abs(value);
  let degrees = Math.floor(absolute);
  let minutes = Math.round((absolute - degrees) * 60);
  // Rounding can carry: 4°60′ is 5°00′.
  if (minutes === 60) {
    degrees += 1;
    minutes = 0;
  }
  return `${degrees}°${String(minutes).padStart(2, '0')}′${hemisphere}`;
}

/**
 * Tick positions across a range, at a round interval in minutes.
 * Used for the graticule labels on the map frame.
 */
export function graticuleTicks(min: number, max: number, wanted = 4): number[] {
  const span = max - min;
  if (span <= 0) return [];

  const minuteSteps = [1, 2, 5, 10, 15, 30, 60];
  const wantedMinutes = (span * 60) / wanted;
  const stepMinutes = minuteSteps.reduce((best, s) =>
    Math.abs(s - wantedMinutes) < Math.abs(best - wantedMinutes) ? s : best,
  );
  // Step in minute space: accumulating a 1/60 fraction in degrees drifts, and
  // rounding the result to tidy it up puts the spacing off a whole minute.
  const ticks: number[] = [];
  const firstMinute = Math.ceil((min * 60) / stepMinutes) * stepMinutes;
  const lastMinute = max * 60 + 1e-9;
  for (let m = firstMinute; m <= lastMinute; m += stepMinutes) {
    ticks.push(m / 60);
  }
  return ticks;
}
