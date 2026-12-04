/**
 * Chart interaction: crosshair, tooltip, click-to-pick-a-year and keyboard.
 *
 * Observable Plot exposes its scales on the element it returns, so the pointer
 * position converts to a year with `plot.scale('x').invert(...)`.
 */

import { nearestYear, type ChartSeries } from './chartSpec';

export interface InteractionOptions {
  /** The element Plot returned. */
  plot: SVGSVGElement | HTMLElement;
  /** Positioned container the crosshair and tooltip are placed in. */
  container: HTMLElement;
  series: ChartSeries[];
  valueLabel: string;
  /** Called when the viewer commits to a year (click or Enter). */
  onPickYear: (year: number) => void;
  /** Called as the crosshair moves; null when the pointer leaves. */
  onHoverZone?: (zoneId: string | null) => void;
  /** Year the app currently has selected, drawn as a persistent marker. */
  selectedYear?: number;
  reducedMotion?: boolean;
}

export interface Interaction {
  destroy(): void;
}

interface PlotWithScale {
  scale(name: string): { apply(value: number): number; invert?(value: number): number } | undefined;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTooltipValue(value: number | null, valueLabel: string): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const label = valueLabel.toLowerCase();
  if (label.includes('lst') || label.includes('°c')) return `${value.toFixed(2)} °C`;
  if (label.includes('mm')) return `${Math.round(value)} mm`;
  if (label.includes('chirps') || label.includes('%')) {
    return `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
  }
  if (label.includes('ratio')) return value.toFixed(2);
  return value.toFixed(3);
}

export function attachInteraction(options: InteractionOptions): Interaction {
  const { plot, container, series, valueLabel } = options;

  const xScale = (plot as unknown as PlotWithScale).scale?.('x');
  const years = [...new Set(series.flatMap((s) => s.points.map((p) => p.year)))].sort(
    (a, b) => a - b,
  );

  if (!xScale || typeof xScale.invert !== 'function' || years.length === 0) {
    return { destroy: () => {} };
  }

  const crosshair = document.createElement('div');
  crosshair.className = 'chart-crosshair';
  crosshair.hidden = true;

  const marker = document.createElement('div');
  marker.className = 'chart-selected-marker';
  marker.hidden = true;

  const tooltip = document.createElement('div');
  tooltip.className = 'chart-tooltip';
  tooltip.hidden = true;
  tooltip.setAttribute('role', 'status');

  container.append(marker, crosshair, tooltip);

  let currentYear: number | null = null;

  const plotRect = () => (plot as HTMLElement).getBoundingClientRect();

  /** Pixel x of a year, relative to the container. */
  function xFor(year: number): number {
    const inPlot = xScale!.apply(year);
    const offset = plotRect().left - container.getBoundingClientRect().left;
    return inPlot + offset;
  }

  function renderTooltip(year: number, pointerX: number): void {
    const entries = series
      .map((s) => {
        const point = s.points.find((p) => p.year === year);
        return point ? { series: s, point } : null;
      })
      .filter((e): e is { series: ChartSeries; point: ChartSeries['points'][number] } => e !== null)
      // Highest value first: the reader is comparing magnitudes.
      .sort((a, b) => (b.point.value ?? -Infinity) - (a.point.value ?? -Infinity));

    if (entries.length === 0) {
      tooltip.hidden = true;
      return;
    }

    const rows = entries
      .map((entry) => {
        const flag = entry.point.lowQuality
          ? '<span class="chart-tip-flag">low quality</span>'
          : '';
        const detail = entry.point.detail
          ? `<span class="chart-tip-detail">${escapeHtml(entry.point.detail)}</span>`
          : '';
        return (
          `<li><span class="chart-tip-swatch" style="background:${escapeHtml(entry.series.color)}"></span>` +
          `<span class="chart-tip-name">${escapeHtml(entry.series.label)}</span>` +
          `<span class="chart-tip-value">${escapeHtml(formatTooltipValue(entry.point.value, valueLabel))}</span>` +
          `${detail}${flag}</li>`
        );
      })
      .join('');

    tooltip.innerHTML =
      `<div class="chart-tip-head">${year} · ${escapeHtml(valueLabel)}</div><ul class="chart-tip-list">${rows}</ul>`;
    tooltip.hidden = false;

    // Flip to the other side of the pointer near the right edge.
    const width = tooltip.offsetWidth;
    const containerWidth = container.clientWidth;
    const left = pointerX + 14 + width > containerWidth ? pointerX - width - 14 : pointerX + 14;
    tooltip.style.left = `${Math.max(4, left)}px`;
    tooltip.style.top = '8px';

    options.onHoverZone?.(entries[0]?.series.zoneId ?? null);
  }

  function showYear(year: number): void {
    currentYear = year;
    const x = xFor(year);
    crosshair.style.left = `${x}px`;
    crosshair.hidden = false;
    renderTooltip(year, x);
  }

  function hide(): void {
    crosshair.hidden = true;
    tooltip.hidden = true;
    currentYear = null;
    options.onHoverZone?.(null);
  }

  function yearAt(clientX: number): number | null {
    const rect = plotRect();
    const value = xScale!.invert!(clientX - rect.left);
    return nearestYear(years, value);
  }

  const onPointerMove = (event: PointerEvent | MouseEvent) => {
    const year = yearAt(event.clientX);
    if (year !== null) showYear(year);
  };

  const onPointerLeave = () => hide();

  const onClick = (event: MouseEvent) => {
    const year = yearAt(event.clientX);
    if (year !== null) options.onPickYear(year);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const index = currentYear === null ? years.length - 1 : years.indexOf(currentYear);
      const next = Math.min(
        years.length - 1,
        Math.max(0, index + (event.key === 'ArrowRight' ? 1 : -1)),
      );
      showYear(years[next]);
    } else if (event.key === 'Home') {
      event.preventDefault();
      showYear(years[0]);
    } else if (event.key === 'End') {
      event.preventDefault();
      showYear(years[years.length - 1]);
    } else if (event.key === 'Enter' || event.key === ' ') {
      if (currentYear === null) return;
      event.preventDefault();
      options.onPickYear(currentYear);
    } else if (event.key === 'Escape') {
      hide();
    }
  };

  const moveEvt = typeof PointerEvent !== 'undefined' ? 'pointermove' : 'mousemove';
  const leaveEvt = typeof PointerEvent !== 'undefined' ? 'pointerleave' : 'mouseleave';

  container.addEventListener(moveEvt, onPointerMove as EventListener);
  container.addEventListener(leaveEvt, onPointerLeave);
  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);

  // The selected year stays marked even with the pointer away.
  if (options.selectedYear !== undefined && years.includes(options.selectedYear)) {
    marker.style.left = `${xFor(options.selectedYear)}px`;
    marker.hidden = false;
  }

  return {
    destroy() {
      container.removeEventListener(moveEvt, onPointerMove as EventListener);
      container.removeEventListener(leaveEvt, onPointerLeave);
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeyDown);
      crosshair.remove();
      tooltip.remove();
      marker.remove();
    },
  };
}

/**
 * Drag across the plot to choose a year range.
 * Used only in the enlarged view, where there is room to aim.
 */
export function attachBrush(
  plot: SVGSVGElement | HTMLElement,
  container: HTMLElement,
  years: number[],
  onBrush: (range: [number, number] | null) => void,
  onBrushState?: (dragging: boolean) => void,
): Interaction {
  const xScale = (plot as unknown as PlotWithScale).scale?.('x');
  if (!xScale || typeof xScale.invert !== 'function' || years.length === 0) {
    return { destroy: () => {} };
  }

  const band = document.createElement('div');
  band.className = 'chart-brush';
  band.hidden = true;
  container.appendChild(band);

  let startX: number | null = null;

  const localX = (clientX: number) =>
    clientX - container.getBoundingClientRect().left;

  const onPointerDown = (event: PointerEvent | MouseEvent) => {
    if (event.button !== 0) return;
    startX = localX(event.clientX);
    band.style.left = `${startX}px`;
    band.style.width = '0px';
    band.hidden = false;
    onBrushState?.(true);
  };

  const onPointerMove = (event: PointerEvent | MouseEvent) => {
    if (startX === null) return;
    const x = localX(event.clientX);
    band.style.left = `${Math.min(startX, x)}px`;
    band.style.width = `${Math.abs(x - startX)}px`;
  };

  const onPointerUp = (event: PointerEvent | MouseEvent) => {
    if (startX === null) return;
    const endX = localX(event.clientX);
    const dragged = Math.abs(endX - startX);
    band.hidden = true;

    const from = startX;
    startX = null;
    onBrushState?.(false);

    if (dragged < 8) return;

    const rect = (plot as HTMLElement).getBoundingClientRect();
    const offset = rect.left - container.getBoundingClientRect().left;
    const a = xScale.invert!(Math.min(from, endX) - offset);
    const b = xScale.invert!(Math.max(from, endX) - offset);

    const lo = Math.max(years[0], Math.round(a));
    const hi = Math.min(years[years.length - 1], Math.round(b));
    if (hi > lo) onBrush([lo, hi]);
  };

  const downEvt = typeof PointerEvent !== 'undefined' ? 'pointerdown' : 'mousedown';
  const moveEvt = typeof PointerEvent !== 'undefined' ? 'pointermove' : 'mousemove';
  const upEvt = typeof PointerEvent !== 'undefined' ? 'pointerup' : 'mouseup';

  container.addEventListener(downEvt, onPointerDown as EventListener);
  container.addEventListener(moveEvt, onPointerMove as EventListener);
  window.addEventListener(upEvt, onPointerUp as EventListener);

  return {
    destroy() {
      container.removeEventListener(downEvt, onPointerDown as EventListener);
      container.removeEventListener(moveEvt, onPointerMove as EventListener);
      window.removeEventListener(upEvt, onPointerUp as EventListener);
      band.remove();
    },
  };
}
