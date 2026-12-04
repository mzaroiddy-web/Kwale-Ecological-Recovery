/**
 * Keeps two MapLibre GL maps showing the same view, without a plugin.
 *
 * Both maps listen for 'move' (covering pan, zoom, pitch, and bearing) and copy
 * the camera to the other. A guard flag stops the echo while one map is being
 * driven programmatically.
 */

import type { Map as MaplibreMap } from 'maplibre-gl';

export interface MapSync {
  /** Stop syncing and remove the handlers. */
  destroy(): void;
}

export function syncMaps(a: MaplibreMap, b: MaplibreMap): MapSync {
  let applying = false;

  const copy = (from: MaplibreMap, to: MaplibreMap) => () => {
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
      applying = false;
    }
  };

  const aToB = copy(a, b);
  const bToA = copy(b, a);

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
