/**
 * Placement maths for the tour callout.
 *
 * Kept pure and free of the DOM so the "never goes off-screen" rule can be
 * unit-tested rather than eyeballed at three screen widths.
 */

export interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Viewport {
  width: number;
  height: number;
}

export type Placement = 'bottom' | 'top' | 'right' | 'left';

export interface Placed {
  top: number;
  left: number;
  placement: Placement;
}

export interface PlaceOptions {
  /** Space between the anchor and the callout. */
  gap?: number;
  /** Minimum distance from the viewport edge. */
  margin?: number;
  /** Order to try; the first that fits wins. */
  order?: Placement[];
}

const DEFAULT_ORDER: Placement[] = ['bottom', 'top', 'right', 'left'];

function fits(
  placement: Placement,
  anchor: Box,
  callout: Size,
  viewport: Viewport,
  gap: number,
  margin: number,
): boolean {
  switch (placement) {
    case 'bottom':
      return anchor.top + anchor.height + gap + callout.height + margin <= viewport.height;
    case 'top':
      return anchor.top - gap - callout.height - margin >= 0;
    case 'right':
      return anchor.left + anchor.width + gap + callout.width + margin <= viewport.width;
    case 'left':
      return anchor.left - gap - callout.width - margin >= 0;
  }
}

function coordsFor(placement: Placement, anchor: Box, callout: Size, gap: number): Placed {
  switch (placement) {
    case 'bottom':
      return {
        placement,
        top: anchor.top + anchor.height + gap,
        left: anchor.left + anchor.width / 2 - callout.width / 2,
      };
    case 'top':
      return {
        placement,
        top: anchor.top - gap - callout.height,
        left: anchor.left + anchor.width / 2 - callout.width / 2,
      };
    case 'right':
      return {
        placement,
        top: anchor.top + anchor.height / 2 - callout.height / 2,
        left: anchor.left + anchor.width + gap,
      };
    case 'left':
      return {
        placement,
        top: anchor.top + anchor.height / 2 - callout.height / 2,
        left: anchor.left - gap - callout.width,
      };
  }
}

function clamp(value: number, min: number, max: number): number {
  // When the callout is larger than the space available, favour the top/left
  // edge: a clipped bottom is recoverable by scrolling, a negative offset is not.
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Where to put the callout for a given anchor.
 *
 * Tries each placement in order and takes the first that fits entirely on
 * screen; if none does, it keeps the first choice. Either way the result is
 * clamped into the viewport, so the callout is always reachable.
 */
export function placeCallout(
  anchor: Box,
  callout: Size,
  viewport: Viewport,
  options: PlaceOptions = {},
): Placed {
  const gap = options.gap ?? 12;
  const margin = options.margin ?? 8;
  const order = options.order ?? DEFAULT_ORDER;

  const chosen =
    order.find((placement) => fits(placement, anchor, callout, viewport, gap, margin)) ??
    order[0];

  const placed = coordsFor(chosen, anchor, callout, gap);

  return {
    placement: chosen,
    left: clamp(placed.left, margin, viewport.width - callout.width - margin),
    top: clamp(placed.top, margin, viewport.height - callout.height - margin),
  };
}

/** Is any part of the box inside the viewport? */
export function isInViewport(box: Box, viewport: Viewport): boolean {
  return (
    box.top + box.height > 0 &&
    box.top < viewport.height &&
    box.left + box.width > 0 &&
    box.left < viewport.width
  );
}

/** Does the box have any area at all? A hidden element measures zero. */
export function hasArea(box: Box): boolean {
  return box.width > 0 && box.height > 0;
}
