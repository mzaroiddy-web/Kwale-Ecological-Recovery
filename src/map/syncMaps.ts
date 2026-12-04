/**
 * Keeps two MapLibre GL JS maps showing the same view, without a plugin.
 *
 * Both maps listen for move and copy the view to the other. A guard flag
 * stops the echo: while one map is being driven programmatically, its own
 * handler does nothing, so the pair cannot push each other around.
 */

import type maplibregl from 'maplibre-gl';

export interface MapSync {
  /** Stop syncing and remove the handlers. */
  destroy(): void;
}

export function syncMaps(a: maplibregl.Map, b: maplibregl.Map): MapSync {
  let applying = false;

  const copy = (from: maplibregl.Map, to: maplibregl.Map) => () => {
    if (applying) return;
    applying = true;
    try {
      to.jumpTo({
        center: from.getCenter(),
        zoom: from.getZoom(),
        bearing: from.getBearing(),
        pitch: from.getPitch(),
      });
    } finally {
      // Release after the view has been applied, including its move events.
      applying = false;
    }
  };

  const aToB = copy(a, b);
  const bToA = copy(b, a);

  // In MapLibre, 'move' fires on pan, zoom, rotate, and pitch (and space-separated event strings aren't supported).
  a.on('move', aToB);
  b.on('move', bToA);

  // Align immediately, so the second map opens on the first one's view.
  aToB();

  return {
    destroy() {
      a.off('move', aToB);
      b.off('move', bToA);
    },
  };
}
