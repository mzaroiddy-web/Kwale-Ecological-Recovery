/**
 * The enlarged chart.
 *
 * The chart is re-rendered at the modal's size, not scaled up as an image, so
 * the axes re-tick and the labels stay the right size. Extras that only make
 * sense with room to aim live here: drag-to-zoom on the time axis, the
 * low-quality display mode, index switching and the downloads.
 */

import type { IndexName } from '../services/IndexService';
import type { AppController } from '../state/controller';
import {
  applyLowQualityMode,
  chartCsvRows,
  visibleSeries,
  visibleYears,
  type ChartRenderOptions,
  type ChartSpec,
  type LowQualityMode,
} from '../charts/chartSpec';
import { attachBrush, attachInteraction, type Interaction } from '../charts/interaction';
import { trapFocus, type FocusTrap } from '../ui/focusTrap';
import { toCSV } from '../utils/csv';
import { el, replace } from '../ui/dom';

const LOW_QUALITY_LABELS: Record<LowQualityMode, string> = {
  ring: 'Ring low-quality years',
  show: 'Show low-quality years plainly',
  hide: 'Hide low-quality years',
};

let openModal: (() => void) | null = null;

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function openChartModal(
  controller: AppController,
  spec: ChartSpec,
  trigger: HTMLElement,
): void {
  // One at a time.
  openModal?.();

  let yearRange: [number, number] | null = null;
  let lowQualityMode: LowQualityMode = 'ring';
  let interaction: Interaction | null = null;
  let brush: Interaction | null = null;
  /** True between pointerdown and pointerup on the plot. */
  let brushing = false;

  const plotHost = el('div', {
    class: 'figure-plot chart-interactive chart-modal-plot',
    tabindex: '0',
    role: 'application',
    'aria-label': `${spec.title}. Arrow keys move between years, Enter selects one. Drag to zoom.`,
  });
  const legend = el('div', { class: 'plot-legend', role: 'group', 'aria-label': 'Zones shown' });
  const captionEl = el('figcaption', { class: 'figure-caption' });
  const summaryEl = el('p', { class: 'figure-summary' });
  const zoomNote = el('span', { class: 'hint' });

  const resetButton = el('button', { type: 'button', text: 'Reset zoom' });
  const lowQualityButton = el('button', { type: 'button' });
  const closeButton = el('button', { type: 'button', text: 'Close' });
  const pngButton = el('button', { type: 'button', text: 'PNG' });
  const svgButton = el('button', { type: 'button', text: 'SVG' });
  const csvButton = el('button', { type: 'button', text: 'CSV' });

  const indexButtons = (['NDVI', 'SAVI'] as IndexName[]).map((name) => {
    const button = el('button', { type: 'button', 'data-index': name, text: name });
    button.addEventListener('click', () => controller.setIndex(name));
    return button;
  });

  const panel = el(
    'div',
    {
      class: 'chart-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': `${spec.title}, enlarged`,
      tabindex: '-1',
    },
    [
      el('div', { class: 'chart-modal-head' }, [
        el('h2', { class: 'chart-modal-title', text: spec.title }),
        el('div', { class: 'chart-modal-tools' }, [
          el('div', { class: 'segmented', role: 'group', 'aria-label': 'Index' }, indexButtons),
          lowQualityButton,
          resetButton,
          el('span', { class: 'chart-modal-sep' }),
          el('span', { class: 'hint', text: 'Download' }),
          pngButton,
          svgButton,
          csvButton,
          closeButton,
        ]),
      ]),
      legend,
      plotHost,
      el('div', { class: 'chart-modal-foot' }, [captionEl, zoomNote]),
      summaryEl,
    ],
  );

  const backdrop = el('div', { class: 'chart-modal-backdrop' }, [panel]);
  document.body.appendChild(backdrop);

  function options(): ChartRenderOptions {
    const state = controller.state;
    return {
      width: Math.max(320, plotHost.clientWidth || 800),
      hidden: state.hiddenZoneIds,
      emphasis: state.hoveredZoneId ?? state.selectedZoneId,
      yearRange,
      lowQualityMode,
      index: state.index,
      selectedYear: state.year,
    };
  }

  function renderLegend(opts: ChartRenderOptions): void {
    const all = spec.series({ ...opts, hidden: new Set<string>() });
    replace(
      legend,
      all.map((series) => {
        const hidden = opts.hidden.has(series.zoneId);
        const button = el('button', {
          type: 'button',
          class: `key key-toggle${hidden ? ' is-off' : ''}`,
          'aria-pressed': String(!hidden),
          title: 'Click to show or hide. Alt-click to show only this zone.',
        });
        button.append(
          el('span', {
            class: 'swatch-inline',
            style: `background:${hidden ? 'transparent' : series.color};border-color:${series.color}`,
          }),
          series.label,
        );
        button.addEventListener('click', (event) => {
          if (event.altKey) {
            controller.showOnlyZone(series.zoneId, all.map((s) => s.zoneId));
          } else {
            controller.toggleZoneHidden(series.zoneId);
          }
        });
        return button;
      }),
    );
  }

  function render(): void {
    const opts = options();
    interaction?.destroy();
    brush?.destroy();
    interaction = null;
    brush = null;

    lowQualityButton.textContent = LOW_QUALITY_LABELS[lowQualityMode];
    resetButton.disabled = yearRange === null;
    for (const button of indexButtons) {
      const isCurrent = button.dataset.index === controller.state.index;
      button.classList.toggle('is-active', isCurrent);
      button.setAttribute('aria-pressed', String(isCurrent));
    }

    renderLegend(opts);

    const plot = spec.render(opts);
    if (!plot) {
      replace(plotHost, [el('p', { class: 'empty-state', text: spec.emptyMessage(opts) })]);
      return;
    }
    replace(plotHost, [plot]);

    const series = applyLowQualityMode(visibleSeries(spec, opts), lowQualityMode);

    interaction = attachInteraction({
      plot,
      container: plotHost,
      series,
      valueLabel: spec.valueLabel(opts),
      selectedYear: opts.selectedYear,
      onPickYear: (year) => controller.setYear(year),
      // Highlighting during a drag would re-render and cancel the drag.
      onHoverZone: (zoneId) => {
        if (!brushing) controller.setHoveredZone(zoneId);
      },
      reducedMotion: prefersReducedMotion(),
    });

    brush = attachBrush(
      plot,
      plotHost,
      visibleYears(series),
      (range) => {
        yearRange = range;
        render();
      },
      (dragging) => {
        brushing = dragging;
      },
    );

    replace(captionEl, [el('b', { text: `${spec.figureNumber} ` }), spec.caption(opts)]);
    summaryEl.textContent = spec.summary(opts);

    const hiddenCount = opts.hidden.size;
    zoomNote.textContent = [
      yearRange ? `Zoomed to ${yearRange[0]}–${yearRange[1]}.` : null,
      hiddenCount > 0 ? `${hiddenCount} zone${hiddenCount === 1 ? '' : 's'} hidden.` : null,
    ]
      .filter(Boolean)
      .join(' ');
  }

  // ---- downloads ---------------------------------------------------------

  function currentSvg(): SVGSVGElement | null {
    return plotHost.querySelector('svg');
  }

  function captionText(): string {
    return `${spec.figureNumber} ${spec.caption(options())}`;
  }

  function serialiseSvg(svg: SVGSVGElement): string {
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    // Plot leaves the background transparent; a printed figure needs white.
    const background = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    background.setAttribute('width', '100%');
    background.setAttribute('height', '100%');
    background.setAttribute('fill', '#FFFFFF');
    clone.insertBefore(background, clone.firstChild);
    return new XMLSerializer().serializeToString(clone);
  }

  function download(name: string, blob: Blob): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }

  svgButton.addEventListener('click', () => {
    const svg = currentSvg();
    if (!svg) return;
    download(`${spec.id}.svg`, new Blob([serialiseSvg(svg)], { type: 'image/svg+xml' }));
  });

  pngButton.addEventListener('click', () => {
    const svg = currentSvg();
    if (!svg) return;

    const scale = 2;
    const width = svg.clientWidth || Number(svg.getAttribute('width')) || 800;
    const height = svg.clientHeight || Number(svg.getAttribute('height')) || 400;
    const caption = captionText();

    const image = new Image();
    const source = serialiseSvg(svg);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    image.onload = () => {
      // Room under the plot for the wrapped caption.
      const lineHeight = 15 * scale;
      const charsPerLine = Math.max(20, Math.floor((width * scale) / (7 * scale)));
      const words = caption.split(' ');
      const lines: string[] = [];
      let line = '';
      for (const word of words) {
        if ((line + word).length > charsPerLine) {
          lines.push(line.trim());
          line = '';
        }
        line += `${word} `;
      }
      if (line.trim()) lines.push(line.trim());

      const captionHeight = lines.length * lineHeight + 16 * scale;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale + captionHeight;

      const context = canvas.getContext('2d');
      if (!context) return;
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, width * scale, height * scale);

      context.fillStyle = '#5F5F5A';
      context.font = `${11 * scale}px "IBM Plex Sans", system-ui, sans-serif`;
      lines.forEach((text, i) => {
        context.fillText(text, 8 * scale, height * scale + 16 * scale + i * lineHeight);
      });

      canvas.toBlob((png) => {
        if (png) download(`${spec.id}.png`, png);
        URL.revokeObjectURL(url);
      }, 'image/png');
    };
    image.src = url;
  });

  csvButton.addEventListener('click', () => {
    const opts = options();
    const series = applyLowQualityMode(visibleSeries(spec, opts), lowQualityMode);
    const label = spec.valueLabel(opts).toLowerCase().replace(/\s+/g, '_');
    const csv = toCSV(chartCsvRows(series, label), {
      headerLines: [
        `chart: ${spec.title} (${spec.figureNumber})`,
        `index: ${opts.index}`,
        yearRange ? `years: ${yearRange[0]}-${yearRange[1]}` : 'years: all',
        `low-quality years: ${lowQualityMode}`,
        `exported: ${new Date().toISOString()}`,
      ],
    });
    download(`${spec.id}.csv`, new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  });

  // ---- lifecycle ---------------------------------------------------------

  resetButton.addEventListener('click', () => {
    yearRange = null;
    render();
  });

  lowQualityButton.addEventListener('click', () => {
    const order: LowQualityMode[] = ['ring', 'show', 'hide'];
    lowQualityMode = order[(order.indexOf(lowQualityMode) + 1) % order.length];
    render();
  });

  // A re-render replaces the plot element, so it must not happen mid-drag.
  const unsubscribe = controller.store.subscribe(() => {
    if (!brushing) render();
  });
  const trap: FocusTrap = trapFocus(panel, trigger);

  function close(): void {
    unsubscribe();
    interaction?.destroy();
    brush?.destroy();
    trap.release();
    backdrop.remove();
    openModal = null;
    window.dispatchEvent(new CustomEvent('kwale:layout-change'));
  }

  openModal = close;

  closeButton.addEventListener('click', close);
  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close();
  });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  });
  window.addEventListener('resize', render);

  render();
  // Measured width is only right once the modal has been laid out.
  requestAnimationFrame(render);
}
