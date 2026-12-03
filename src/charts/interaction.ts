/**
 * Chart interaction: crosshair, tooltip, click-to-pick-a-year and keyboard.
 *
 * Observable Plot exposes its scales on the element it returns, so the pointer
 * position converts to a year with `plot.scale('x').invert(...)`. That keeps
 * this to Plot plus plain DOM, with no extra charting dependency.
 *
 * The same module serves the panel chart and the enlarged one, so the two
 * behave identically.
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

function formatValue(value: number | null): string {
  return value === null ? '—' : value.toFixed(3);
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
        const detail = entry.point.detail ? `<span class="chart-tip-detail">${entry.point.detail}</span>` : '';
        return (
          `<li><span class="chart-tip-swatch" style="background:${entry.series.color}"></span>` +
          `<span class="chart-tip-name">${entry.series.label}</span>` +
          `<span class="chart-tip-value">${formatValue(entry.point.value)}</span>` +
          `${detail}${flag}</li>`
        );
      })
      .join('');

    tooltip.innerHTML =
      `<div class="chart-tip-head">${year} · ${valueLabel}</div><ul class="chart-tip-list">${rows}</ul>`;
    tooltip.hidden = false;

    // Flip to the other side of the pointer near the right edge.
    const width = tooltip.offsetWidth;
    const containerWidth = container.clientWidth;
    const left = pointerX + 14 + width > containerWidth ? pointerX - width - 14 : pointerX + 14;
    tooltip.style.left = `${Math.max(4, left)}px`;
    tooltip.style.top = `8px`;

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

  container.addEventListener('pointermove', onPointerMove);
  container.addEventListener('mousemove', onPointerMove as EventListener);
  container.addEventListener('pointerleave', onPointerLeave);
  container.addEventListener('mouseleave', onPointerLeave);
  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeyDown);

  // The selected year stays marked even with the pointer away.
  if (options.selectedYear !== undefined && years.includes(options.selectedYear)) {
    marker.style.left = `${xFor(options.selectedYear)}px`;
    marker.hidden = false;
  }

  return {
    destroy() {
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('mousemove', onPointerMove as EventListener);
      container.removeEventListener('pointerleave', onPointerLeave);
      container.removeEventListener('mouseleave', onPointerLeave);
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
  /**
   * Told when a drag starts and ends. The caller must stop re-rendering in
   * between: a re-render replaces the plot and would throw away the drag
   * half-way through, which is exactly what a hover-driven redraw did.
   */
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

  // Both pointer and mouse events are handled: some environments (and older
  // browsers) deliver only the latter, and a brush that silently never fires
  // is hard to notice.
  const onPointerDown = (event: PointerEvent | MouseEvent) => {
    // Left button only, and never on the toolbar controls above the plot.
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
    // Both families can fire for one gesture; the first consumes startX.
    if (startX === null) return;
    const endX = localX(event.clientX);
    const dragged = Math.abs(endX - startX);
    band.hidden = true;

    const from = startX;
    startX = null;
    onBrushState?.(false);

    // A click, not a drag: leave the year selection to the click handler.
    if (dragged < 8) return;

    const rect = (plot as HTMLElement).getBoundingClientRect();
    const offset = rect.left - container.getBoundingClientRect().left;
    const a = xScale.invert!(Math.min(from, endX) - offset);
    const b = xScale.invert!(Math.max(from, endX) - offset);

    const lo = Math.max(years[0], Math.round(a));
    const hi = Math.min(years[years.length - 1], Math.round(b));
    if (hi > lo) onBrush([lo, hi]);
  };

  container.addEventListener('pointerdown', onPointerDown);
  container.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  container.addEventListener('mousedown', onPointerDown);
  container.addEventListener('mousemove', onPointerMove);
  window.addEventListener('mouseup', onPointerUp);

  return {
    destroy() {
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('mousedown', onPointerDown);
      container.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('mouseup', onPointerUp);
      band.remove();
    },
  };
}
