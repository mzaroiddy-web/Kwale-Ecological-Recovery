/**
 * A chart in the analysis panel: a static preview that opens the interactive
 * version when clicked.
 *
 * Nothing in the panel responds to hovering, and clicking it does not change
 * the selected year. At panel width a crosshair and a seven-row tooltip are
 * more noise than help, and a stray click silently moving the year is worse.
 * The panel answers "what is the shape of this?"; the enlarged view answers
 * "what exactly happened in 2014?".
 *
 * All interaction therefore lives in ChartModal: crosshair, tooltip,
 * click-to-select-a-year, legend toggles, keyboard, zoom and the downloads.
 */

import type { AppController } from '../state/controller';
import type { ChartRenderOptions, ChartSpec } from '../charts/chartSpec';
import { el, replace } from '../ui/dom';
import { openChartModal } from './ChartModal';

/** Wording for the button that opens the interactive view; edit here. */
const ENLARGE_LABEL = 'View larger graph';

export interface ChartFrameHandle {
  element: HTMLElement;
  render(): void;
}

export function createChartFrame(
  controller: AppController,
  spec: ChartSpec,
): ChartFrameHandle {
  const legend = el('div', { class: 'plot-legend' });
  const captionEl = el('figcaption', { class: 'figure-caption' });
  const summaryEl = el('p', { class: 'figure-summary' });

  // A labelled button, not just an icon: the panel chart is static, so the
  // way to the interactive version has to be obvious rather than discovered.
  const enlargeButton = el('button', {
    type: 'button',
    class: 'chart-enlarge',
    'aria-label': `${ENLARGE_LABEL}: ${spec.title}`,
    title: 'Opens tooltips, zoom and downloads',
  });
  enlargeButton.append(
    el('span', { class: 'chart-enlarge-icon', 'aria-hidden': 'true', text: '⤢' }),
    ENLARGE_LABEL,
  );

  // The plot is one big control: clicking or pressing Enter opens the
  // interactive view. It is not a figure you can poke at in place.
  const plotHost = el('div', {
    class: 'figure-plot chart-static',
    role: 'button',
    tabindex: '0',
    'aria-label': `${spec.title}. Open the enlarged, interactive view.`,
  });

  function open(): void {
    openChartModal(controller, spec, enlargeButton);
  }

  // A second, inline way in, under the chart where the eye finishes.
  const enlargeLink = el('button', {
    type: 'button',
    class: 'chart-enlarge-link',
    text: `${ENLARGE_LABEL} for tooltips, zoom and downloads`,
  });
  enlargeLink.addEventListener('click', (event) => {
    event.stopPropagation();
    open();
  });

  plotHost.addEventListener('click', open);
  plotHost.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });
  enlargeButton.addEventListener('click', (event) => {
    event.stopPropagation();
    open();
  });

  function options(): ChartRenderOptions {
    const state = controller.state;
    return {
      width: Math.max(260, plotHost.clientWidth || 360),
      hidden: state.hiddenZoneIds,
      // Only the selected zone is emphasised here; there is no hover state.
      emphasis: state.selectedZoneId,
      yearRange: null,
      lowQualityMode: 'ring',
      index: state.index,
      selectedYear: state.year,
    };
  }

  /** A plain key, not switches: toggling belongs to the enlarged view. */
  function renderLegend(opts: ChartRenderOptions): void {
    const all = spec.series({ ...opts, hidden: new Set<string>() });
    if (all.length === 0) {
      replace(legend, [el('span', { class: 'key', text: 'No zones drawn' })]);
      return;
    }

    replace(
      legend,
      all.map((series) => {
        const hidden = opts.hidden.has(series.zoneId);
        const key = el('span', {
          class: `key${hidden ? ' is-off' : ''}`,
          title: hidden ? 'Hidden in the enlarged view' : undefined,
        });
        key.append(
          el('span', {
            class: 'swatch-inline',
            style: `background:${hidden ? 'transparent' : series.color};border-color:${series.color}`,
          }),
          `${series.label} (${series.type})`,
        );
        return key;
      }),
    );
  }

  function render(): void {
    const opts = options();
    renderLegend(opts);

    const plot = spec.render(opts);
    if (!plot) {
      replace(plotHost, [el('p', { class: 'empty-state', text: spec.emptyMessage(opts) })]);
      captionEl.textContent = '';
      summaryEl.textContent = '';
      return;
    }

    replace(plotHost, [plot]);
    replace(captionEl, [
      el('b', { text: `${spec.figureNumber} ` }),
      spec.caption(opts),
    ]);
    summaryEl.textContent = spec.summary(opts);
  }

  const element = el('figure', { class: 'figure chart-figure' }, [
    el('div', { class: 'chart-head' }, [legend, enlargeButton]),
    plotHost,
    el('div', { class: 'chart-foot' }, [enlargeLink]),
    captionEl,
    summaryEl,
  ]);

  return { element, render };
}
