/**
 * Year selector: a range slider with previous/next buttons, the season window
 * label, and a data-quality flag when the selected year is thin.
 *
 * The slider is a native <input type="range">, so arrow keys, Home/End and
 * Page Up/Down work without extra code.
 */

import { LOW_QUALITY_THRESHOLD, YEAR_END, YEAR_START, seasonLabel } from '../config/app';
import type { AppController } from '../state/controller';
import { drawnZoneIds, isLowQuality, statRow } from '../state/selectors';
import { OPEN_REPORT_EVENT } from './ReportBuilder';
import { el } from '../ui/dom';

export function YearSelector(controller: AppController): HTMLElement {
  const years = () => controller.state.years;

  const slider = el('input', {
    type: 'range',
    min: String(years()[0] ?? YEAR_START),
    max: String(years()[years().length - 1] ?? YEAR_END),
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
    const first = state.years[0] ?? YEAR_START;
    const last = state.years[state.years.length - 1] ?? YEAR_END;
    slider.min = String(first);
    slider.max = String(last);
    slider.value = String(state.year);
    value.textContent = String(state.year);
    season.textContent =
      state.index === 'CHIRPS' ? `Annual ${state.year}` : seasonLabel(state.year);
    prev.disabled = state.year <= first;
    next.disabled = state.year >= last;

    if (state.index === 'CHIRPS') {
      flag.hidden = true;
      return;
    }

    const threshold = state.meta?.lowQualityThreshold ?? LOW_QUALITY_THRESHOLD;
    flag.title = `Fewer than ${Math.round(threshold * 100)} % of pixels were valid in at least one zone this year`;
    const anyLow = drawnZoneIds(state).some((zoneId) =>
      isLowQuality(statRow(state.statsRows, zoneId, state.year), threshold),
    );
    flag.hidden = !anyLow;
  };

  controller.store.watch((s) => s.year, sync);
  controller.store.watch((s) => s.years, sync);
  controller.store.watch((s) => s.index, sync);
  controller.store.watch((s) => s.meta, sync);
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
