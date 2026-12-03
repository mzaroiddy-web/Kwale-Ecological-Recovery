import { describe, expect, it } from 'vitest';
import { hasArea, isInViewport, placeCallout, type Box } from '../position';

const VIEWPORT = { width: 1440, height: 900 };
const CALLOUT = { width: 320, height: 180 };

const box = (over: Partial<Box> = {}): Box => ({
  top: 400,
  left: 600,
  width: 200,
  height: 40,
  ...over,
});

describe('placeCallout', () => {
  it('prefers below the anchor when there is room', () => {
    const placed = placeCallout(box(), CALLOUT, VIEWPORT);
    expect(placed.placement).toBe('bottom');
    expect(placed.top).toBe(400 + 40 + 12);
  });

  it('centres horizontally on the anchor', () => {
    const placed = placeCallout(box(), CALLOUT, VIEWPORT);
    // anchor centre 700, callout half-width 160
    expect(placed.left).toBe(540);
  });

  it('flips above when the anchor is near the bottom edge', () => {
    const placed = placeCallout(box({ top: 820 }), CALLOUT, VIEWPORT);
    expect(placed.placement).toBe('top');
    expect(placed.top).toBe(820 - 12 - 180);
  });

  it('goes to the side when neither above nor below fits', () => {
    // A tall anchor filling the viewport leaves only horizontal room.
    const placed = placeCallout(box({ top: 0, height: 900 }), CALLOUT, VIEWPORT);
    expect(['right', 'left']).toContain(placed.placement);
  });

  it('never places the callout off the left edge', () => {
    const placed = placeCallout(box({ left: 0, width: 40 }), CALLOUT, VIEWPORT);
    expect(placed.left).toBeGreaterThanOrEqual(8);
  });

  it('never places the callout off the right edge', () => {
    const placed = placeCallout(box({ left: 1400, width: 40 }), CALLOUT, VIEWPORT);
    expect(placed.left + CALLOUT.width).toBeLessThanOrEqual(VIEWPORT.width - 8);
  });

  it('stays on screen at phone width', () => {
    const phone = { width: 375, height: 812 };
    const callout = { width: 345, height: 200 };
    const placed = placeCallout(box({ top: 700, left: 10, width: 355 }), callout, phone);
    expect(placed.left).toBeGreaterThanOrEqual(0);
    expect(placed.top).toBeGreaterThanOrEqual(0);
    expect(placed.left + callout.width).toBeLessThanOrEqual(phone.width);
    expect(placed.top + callout.height).toBeLessThanOrEqual(phone.height);
  });

  it('falls back to the first placement when nothing fits, still clamped', () => {
    const tiny = { width: 320, height: 300 };
    const placed = placeCallout(box({ top: 0, height: 812 }), tiny, { width: 320, height: 300 });
    expect(placed.top).toBeGreaterThanOrEqual(0);
    expect(placed.left).toBeGreaterThanOrEqual(0);
  });

  it('honours a custom gap and margin', () => {
    const placed = placeCallout(box(), CALLOUT, VIEWPORT, { gap: 30, margin: 40 });
    expect(placed.top).toBe(400 + 40 + 30);
  });

  it('respects a custom placement order', () => {
    const placed = placeCallout(box(), CALLOUT, VIEWPORT, { order: ['right', 'bottom'] });
    expect(placed.placement).toBe('right');
  });
});

describe('isInViewport', () => {
  it('accepts a box on screen', () => {
    expect(isInViewport(box(), VIEWPORT)).toBe(true);
  });

  it('rejects a box scrolled above the viewport', () => {
    expect(isInViewport(box({ top: -100, height: 40 }), VIEWPORT)).toBe(false);
  });

  it('rejects a box below the viewport', () => {
    expect(isInViewport(box({ top: 1000 }), VIEWPORT)).toBe(false);
  });

  it('accepts a box only partly visible', () => {
    expect(isInViewport(box({ top: 880, height: 40 }), VIEWPORT)).toBe(true);
  });
});

describe('hasArea', () => {
  it('is false for a hidden element, which measures zero', () => {
    expect(hasArea(box({ width: 0, height: 0 }))).toBe(false);
    expect(hasArea(box({ height: 0 }))).toBe(false);
  });

  it('is true for a visible element', () => {
    expect(hasArea(box())).toBe(true);
  });
});
