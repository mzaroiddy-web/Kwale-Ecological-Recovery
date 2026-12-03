/**
 * Year selector: a range slider with previous/next buttons, the season window
 * label, and a data-quality flag when the selected year is thin.
 *
 * The slider is a native <input type="range">, so arrow keys, Home/End and
 * Page Up/Down work without extra code.
 */

import { seasonLabel } from '../config/app';
import type { AppController } from '../state/controller';
import { isLowQuality, statRow, drawnZoneIds } from '../state/selectors';
import { OPEN_REPORT_EVENT } from './ReportBuilder';
import { el } from '../ui/dom';

export function YearSelector(controller: AppController): HTMLElement {
  const years = () => controller.state.years;

  const slider = el('input', {
    type: 'range',
    min: String(years()[0]),
    max: String(years()[years().length - 1]),
    step: '1',
    value: String(controller.state.year),
    id: 'year-slider',
    'aria-label': 'Analysis year',
  }) as HTMLInputElement;

  const prev = el('button', {
    type: 'button',
    'aria-label': 'Previous year',
    title: 'Previous year',
    text: '‹',
  });
  const next = el('button', {
    type: 'button',
    'aria-label': 'Next year',
    title: 'Next year',
    text: '›',
  });

  const value = el('span', {
    class: 'year-value',
    'aria-live': 'polite',
    text: String(controller.state.year),
  });
  const season = el('span', { class: 'season-window', text: seasonLabel(controller.state.year) });
  const flag = el('span', {
    class: 'quality-flag',
    'data-tour': 'quality',
    text: 'Low data quality',
    title: 'Fewer than 70 % of pixels were valid in at least one zone this year',
  });
  flag.hidden = true;

  slider.addEventListener('input', () => controller.setYear(Number(slider.value)));
  prev.addEventListener('click', () => controller.stepYear(-1));
  next.addEventListener('click', () => controller.stepYear(1));

  const sync = () => {
    const state = controller.state;
    const first = state.years[0];
    const last = state.years[state.years.length - 1];
    slider.min = String(first);
    slider.max = String(last);
    slider.value = String(state.year);
    value.textContent = String(state.year);
    season.textContent = seasonLabel(state.year);
    prev.disabled = state.year <= first;
    next.disabled = state.year >= last;

    const anyLow = drawnZoneIds(state).some((zoneId) =>
      isLowQuality(statRow(state.statsRows, zoneId, state.year)),
    );
    flag.hidden = !anyLow;
  };

  controller.store.watch((s) => s.year, sync);
  controller.store.watch((s) => s.years, sync);
  controller.store.watch((s) => s.statsRows, sync);
  controller.store.watch((s) => s.zoneFeatures, sync);
  sync();

  // Opens the report builder with this year already chosen as the status year.
  const reportButton = el('button', {
    type: 'button',
    class: 'year-report',
    text: 'Report on this year',
  });
  reportButton.addEventListener('click', () => {
    window.dispatchEvent(
      new CustomEvent(OPEN_REPORT_EVENT, {
        detail: { year: controller.state.year, type: 'status', trigger: reportButton },
      }),
    );
  });

  return el('div', { class: 'rail-block', 'data-tour': 'year' }, [
    el('span', { class: 'label', text: 'Year' }),
    el('div', { class: 'year-row' }, [prev, value, next]),
    slider,
    el('div', { class: 'year-row' }, [season]),
    flag,
    reportButton,
  ]);
}
