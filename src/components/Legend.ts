/**
 * Continuous legend for the index raster: a gradient bar built from the shared
 * palette, tick values across the domain, units, and a note that values beyond
 * the domain are clamped.
 */

import { INDEX_DOMAIN, legendTicks, paletteGradient } from '../config/palette';
import type { AppController } from '../state/controller';
import { formatIndex } from '../utils/format';
import { el, replace } from '../ui/dom';

export function Legend(controller: AppController): HTMLElement {
  const bar = el('div', {
    class: 'legend-bar',
    style: `background:${paletteGradient()}`,
    role: 'img',
  });
  const ticks = el('div', { class: 'legend-ticks' });
  const note = el('p', { class: 'legend-note' });
  const title = el('span', { class: 'label' });

  const sync = () => {
    const index = controller.state.index;
    const [min, max] = INDEX_DOMAIN[index];
    title.textContent = `${index} (unitless index)`;
    replace(
      ticks,
      legendTicks(index).map((value) => el('span', { text: formatIndex(value) })),
    );
    bar.setAttribute(
      'aria-label',
      `${index} colour ramp from ${formatIndex(min)}, bare ground, to ${formatIndex(max)}, dense vegetation`,
    );
    note.textContent = `Domain ${formatIndex(min)} to ${formatIndex(max)}; values outside are clamped.`;
  };

  controller.store.watch((s) => s.index, sync);
  sync();

  return el('div', { class: 'legend' }, [title, bar, ticks, note]);
}
