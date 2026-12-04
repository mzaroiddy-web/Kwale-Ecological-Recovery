/**
 * Parameter toggle: NDVI | SAVI | LST | CHIRPS, as a segmented control.
 * Implemented with real buttons in a radiogroup so arrow keys and screen
 * readers behave as expected.
 */

import type { IndexName } from '../services/IndexService';
import type { AppController } from '../state/controller';
import { el } from '../ui/dom';

const OPTIONS: { id: IndexName; label: string }[] = [
  { id: 'NDVI', label: 'NDVI' },
  { id: 'SAVI', label: 'SAVI' },
  { id: 'LST', label: 'LST (°C)' },
  { id: 'CHIRPS', label: 'CHIRPS' },
];

export function IndexToggle(controller: AppController): HTMLElement {
  const buttons = OPTIONS.map(({ id, label }) =>
    el('button', {
      type: 'button',
      role: 'radio',
      'aria-checked': String(controller.state.index === id),
      'data-index': id,
      text: label,
    }),
  );

  const group = el(
    'div',
    {
      class: 'segmented segmented--grid',
      role: 'radiogroup',
      'aria-label': 'Ecological parameter',
    },
    buttons,
  );

  const sync = (index: IndexName) => {
    for (const button of buttons) {
      const isCurrent = button.dataset.index === index;
      button.setAttribute('aria-checked', String(isCurrent));
      button.classList.toggle('is-active', isCurrent);
      button.tabIndex = isCurrent ? 0 : -1;
    }
  };

  for (const [i, button] of buttons.entries()) {
    button.addEventListener('click', () => controller.setIndex(OPTIONS[i].id));
    button.addEventListener('keydown', (event) => {
      const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
      const next = (i + delta + OPTIONS.length) % OPTIONS.length;
      controller.setIndex(OPTIONS[next].id);
      buttons[next].focus();
    });
  }

  controller.store.watch((s) => s.index, sync);
  sync(controller.state.index);

  return el('div', { class: 'rail-block', 'data-tour': 'index' }, [
    el('span', { class: 'label', id: 'index-label', text: 'Parameter' }),
    group,
  ]);
}
