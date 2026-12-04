/**
 * Continuous legend for the index surface: a gradient bar built from the
 * index's palette, tick values across the domain, units, and a clamping note.
 */

import { INDEX_DOMAIN, legendTicks, paletteGradient } from '../config/palette';
import type { IndexName } from '../services/IndexService';
import type { AppController } from '../state/controller';
import { formatIndex } from '../utils/format';
import { el, replace } from '../ui/dom';

const LEGEND_TITLE: Record<IndexName, string> = {
  NDVI: 'NDVI (unitless index)',
  SAVI: 'SAVI (unitless index)',
  LST: 'LST (Land Surface Temperature, °C)',
  CHIRPS: 'CHIRPS (Rainfall anomaly, %)',
};

const LEGEND_ENDPOINTS: Record<IndexName, [string, string]> = {
  NDVI: ['bare ground', 'dense vegetation'],
  SAVI: ['bare ground', 'dense vegetation'],
  LST: ['cooler vegetated surface', 'hot bare sand'],
  CHIRPS: ['severe drought', 'very wet'],
};

export function Legend(controller: AppController): HTMLElement {
  const bar = el('div', {
    class: 'legend-bar',
    role: 'img',
  });
  const ticks = el('div', { class: 'legend-ticks' });
  const note = el('p', { class: 'legend-note' });
  const title = el('span', { class: 'label' });

  const sync = () => {
    const index = controller.state.index;
    const [min, max] = INDEX_DOMAIN[index];
    const [lowLabel, highLabel] = LEGEND_ENDPOINTS[index];

    title.textContent = LEGEND_TITLE[index];
    bar.style.background = paletteGradient(index);

    replace(
      ticks,
      legendTicks(index).map((value) => el('span', { text: formatIndex(value, index) })),
    );

    bar.setAttribute(
      'aria-label',
      `${index} colour ramp from ${formatIndex(min, index)}, ${lowLabel}, to ${formatIndex(max, index)}, ${highLabel}`,
    );

    note.textContent =
      index === 'CHIRPS'
        ? `Study-area annual anomaly vs. 1991–2020 climatology (${formatIndex(min, index)} to ${formatIndex(max, index)}).`
        : `Domain ${formatIndex(min, index)} to ${formatIndex(max, index)}; values outside are clamped.`;
  };

  controller.store.watch((s) => s.index, sync);
  sync();

  return el('div', { class: 'legend' }, [title, bar, ticks, note]);
}
