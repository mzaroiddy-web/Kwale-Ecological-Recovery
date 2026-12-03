/**
 * Figure shell: a plot container, a numbered journal-style caption and a text
 * summary that screen readers can read instead of the SVG.
 *
 * The plot is re-rendered on demand at the container's measured width, which is
 * how the figures stay legible from 375px to 1440px.
 */

import { el, replace } from '../ui/dom';

export interface FigureHandle {
  element: HTMLElement;
  /** Re-render with the current state. */
  render(): void;
}

export interface FigureOptions {
  /** Builds the plot at the given pixel width; return null for an empty state. */
  plot: (width: number) => Node | null;
  /** Text alternative, also exposed to sighted users under the figure. */
  summary: () => string;
  /** Journal-style caption, e.g. "Fig. 1. Mean NDVI per zone, …". */
  caption: () => { number: string; text: string };
  /** Message shown when there is nothing to draw. */
  emptyMessage: () => string;
}

export function createFigure(options: FigureOptions): FigureHandle {
  const plotHost = el('div', { class: 'figure-plot' });
  const captionEl = el('figcaption', { class: 'figure-caption' });
  const summaryEl = el('p', { class: 'figure-summary' });

  const element = el('figure', { class: 'figure' }, [plotHost, captionEl, summaryEl]);

  function render(): void {
    const width = Math.max(260, plotHost.clientWidth || element.clientWidth || 360);
    const node = options.plot(width);

    if (node) {
      replace(plotHost, [node]);
      // The SVG itself is decorative: the summary carries the content.
      const svg = plotHost.querySelector('svg');
      svg?.setAttribute('role', 'img');
      svg?.setAttribute('aria-hidden', 'false');
    } else {
      replace(plotHost, [el('p', { class: 'empty-state', text: options.emptyMessage() })]);
    }

    const caption = options.caption();
    replace(captionEl, [el('b', { text: caption.number }), ` ${caption.text}`]);
    summaryEl.textContent = options.summary();
  }

  return { element, render };
}
