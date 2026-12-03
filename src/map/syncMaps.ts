/**
 * Keeps two Leaflet maps showing the same view, without a plugin.
 *
 * Both maps listen for move/zoom and copy the view to the other. A guard flag
 * stops the echo: while one map is being driven programmatically, its own
 * handler does nothing, so the pair cannot push each other around.
 */

import type L from 'leaflet';

export interface MapSync {
  /** Stop syncing and remove the handlers. */
  destroy(): void;
}

export function syncMaps(a: L.Map, b: L.Map): MapSync {
  let applying = false;

  const copy = (from: L.Map, to: L.Map) => () => {
    if (applying) return;
    applying = true;
    try {
      to.setView(from.getCenter(), from.getZoom(), { animate: false });
    } finally {
      // Release after the view has been applied, including its move events.
      applying = false;
    }
  };

  const aToB = copy(a, b);
  const bToA = copy(b, a);

  a.on('move zoom', aToB);
  b.on('move zoom', bToA);

  // Align immediately, so the second map opens on the first one's view.
  aToB();

  return {
    destroy() {
      a.off('move zoom', aToB);
      b.off('move zoom', bToA);
    },
  };
}
