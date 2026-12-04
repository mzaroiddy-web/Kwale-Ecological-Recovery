/**
 * Report builder: choose a report type and its options, preview the result,
 * print it, or download the matching data package.
 *
 * The builder and the rendered report share one overlay. Printing is the
 * browser's own: the print stylesheet hides the app and the toolbar, so the
 * preview on screen is the document that comes out.
 */

import { LOW_QUALITY_THRESHOLD, seasonLabel } from '../config/app';
import {
  REPORT_SECTIONS,
  REPORT_TYPES,
  type ReportSectionId,
  type ReportType,
} from '../config/report';
import type { IndexName, IndexSurface, Scene, StatRow } from '../services/IndexService';
import type { AppController } from '../state/controller';
import { drawnZones } from '../state/selectors';
import { buildChangeReport } from '../report/change';
import { packageEntries } from '../report/csv';
import {
  buildStatusSnapshot,
  latestGoodYear,
  type SnapshotZone,
  type StatusSnapshot,
} from '../report/snapshot';
import { toCSV, type CsvRow } from '../utils/csv';
import { downloadZip } from '../utils/zip';
import { trapFocus, type FocusTrap } from '../ui/focusTrap';
import { el, replace } from '../ui/dom';
import { renderChangeReport, renderStatusReport, type ReportContext } from './ReportView';

/** Fired by the header button and the Year panel's "Report on this year". */
export const OPEN_REPORT_EVENT = 'kwale:open-report';

const REPORTABLE_INDICES: IndexName[] = ['NDVI', 'SAVI', 'LST'];

export interface OpenReportDetail {
  /** Preselect this year as the status year. */
  year?: number;
  type?: ReportType;
  trigger?: HTMLElement | null;
}

export interface ReportBuilder {
  element: HTMLElement;
  open(detail?: OpenReportDetail): void;
  close(): void;
}

export function createReportBuilder(controller: AppController): ReportBuilder {
  let open = false;
  let trap: FocusTrap | null = null;
  let type: ReportType = 'status';
  let statusYear: number | null = null;
  let fromYear: number | null = null;
  let toYear: number | null = null;
  let indices: IndexName[] = [];
  let zoneIds = new Set<string>();
  let sections = new Set<ReportSectionId>(
    REPORT_SECTIONS.filter((s) => s.default).map((s) => s.id),
  );
  let lastSnapshot: StatusSnapshot | null = null;
  /** Author's replacement for the generated map title; empty means generated. */
  let mapTitleOverride = '';
  /** index:year -> surface, or null once a fetch came back empty. */
  const surfaceCache = new Map<string, IndexSurface | null>();
  const surfacePending = new Set<string>();
  /** index -> full zonal series, so multi-index reports never come up blank. */
  const seriesCache = new Map<IndexName, StatRow[]>();
  const seriesPending = new Set<IndexName>();

  const optionsHost = el('div', { class: 'report-options' });
  const previewHost = el('div', { class: 'report-preview' });

  const printButton = el('button', { type: 'button', class: 'is-active', text: 'Print / Save PDF' });
  const dataButton = el('button', { type: 'button', text: 'Download data (.zip)' });
  const closeButton = el('button', { type: 'button', text: 'Close' });

  const panel = el(
    'div',
    {
      class: 'report-panel',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': 'Report builder',
      tabindex: '-1',
    },
    [
      el('div', { class: 'report-toolbar' }, [
        el('h2', { class: 'report-toolbar-title', text: 'Report builder' }),
        el('div', { class: 'report-toolbar-actions' }, [printButton, dataButton, closeButton]),
      ]),
      el('div', { class: 'report-body' }, [optionsHost, previewHost]),
    ],
  );

  const backdrop = el('div', { class: 'report-backdrop' }, [panel]);
  backdrop.hidden = true;

  // ---- helpers -----------------------------------------------------------

  function zonesForSnapshot(): SnapshotZone[] {
    return drawnZones(controller.state)
      .filter((z) => zoneIds.has(z.id))
      .map((z) => ({
        id: z.id,
        name: z.name,
        type: z.type,
        color: z.color,
        areaHa: z.areaHa,
      }));
  }

  function scenesFor(year: number): Scene[] {
    return controller.state.scenes[year] ?? [];
  }

  function scenesByYear(): Record<number, number> {
    const out: Record<number, number> = {};
    for (const [year, list] of Object.entries(controller.state.scenes)) {
      out[Number(year)] = list.length;
    }
    return out;
  }

  /**
   * Read the zonal series for any reportable index. Uses the store when it
   * already matches, otherwise fetches lazily and re-renders once ready.
   */
  function seriesFor(index: IndexName): StatRow[] {
    const state = controller.state;
    if (state.index === index && state.seriesStatus === 'ready') {
      seriesCache.set(index, state.seriesRows);
      return state.seriesRows;
    }
    const cached = seriesCache.get(index);
    if (cached) return cached;

    if (!seriesPending.has(index)) {
      seriesPending.add(index);
      void controller.fetchSeries(index).then((rows) => {
        seriesPending.delete(index);
        seriesCache.set(index, rows);
        if (open) {
          renderOptions();
          renderPreview();
        }
      });
    }
    return [];
  }

  function snapshotFor(index: IndexName): StatusSnapshot {
    return buildStatusSnapshot({
      index,
      statusYear: statusYear ?? controller.state.year,
      rows: seriesFor(index),
      zones: zonesForSnapshot(),
      meta: controller.state.meta,
      scenesByYear: scenesByYear(),
    });
  }

  /**
   * Surfaces are fetched lazily and cached: the report can show a year the map
   * is not displaying, and the baseline inset is always a different year.
   * A miss schedules a fetch and re-renders when it lands.
   */
  function surfaceFor(index: IndexName, year: number): IndexSurface | null {
    const key = `${index}:${year}`;
    if (surfaceCache.has(key)) return surfaceCache.get(key) ?? null;

    if (!surfacePending.has(key)) {
      surfacePending.add(key);
      void controller.fetchSurface(index, year).then((surface) => {
        surfacePending.delete(key);
        surfaceCache.set(key, surface);
        if (open) renderPreview();
      });
    }
    return null;
  }

  /** The year the baseline inset shows: the end of the pre-mining window. */
  function baselineYearFor(): number | null {
    const years = controller.state.meta?.baseline?.years;
    if (!years || years.length < 2) return null;
    return Number(years[1]);
  }

  function contextFor(index: IndexName, year: number): ReportContext {
    const state = controller.state;
    const colors: Record<string, string> = {};
    for (const zone of drawnZones(state)) colors[zone.id] = zone.color;

    const allZones = drawnZones(state).map((z) => ({
      id: z.id,
      name: z.name,
      type: z.type,
    }));

    const main = surfaceFor(index, year);
    const baselineYear = baselineYearFor();
    const baseline =
      baselineYear !== null && baselineYear !== year ? surfaceFor(index, baselineYear) : null;

    return {
      meta: state.meta,
      geo: controller.geoBundle,
      surface: main ? { geojson: main.geojson, classes: main.classes } : null,
      baselineSurface: baseline ? { geojson: baseline.geojson, classes: baseline.classes } : null,
      baselineSurfaceYear: baselineYear,
      scenes: scenesFor(year),
      zoneColors: colors,
      sections,
      allZones,
      mapTitleOverride,
      changeSurfaces:
        type === 'change'
          ? [
              surfaceFor(index, fromYear ?? state.years[0]),
              surfaceFor(index, toYear ?? state.year),
            ].map((s2) => (s2 ? { geojson: s2.geojson, classes: s2.classes } : null))
          : undefined,
    };
  }

  // ---- rendering ---------------------------------------------------------

  function renderPreview(): void {
    const state = controller.state;

    if (zoneIds.size === 0 || indices.length === 0) {
      replace(previewHost, [
        el('p', {
          class: 'report-empty',
          text: 'Choose at least one zone and one index to build a report.',
        }),
      ]);
      return;
    }

    const docs: Node[] = [];

    if (type === 'status') {
      for (const index of indices) {
        const snapshot = snapshotFor(index);
        if (index === indices[0]) lastSnapshot = snapshot;
        docs.push(renderStatusReport(snapshot, contextFor(index, snapshot.statusYear)));
      }
    } else {
      const from = fromYear ?? state.years[0];
      const to = toYear ?? state.year;
      for (const index of indices) {
        const report = buildChangeReport({
          index,
          fromYear: from,
          toYear: to,
          rows: seriesFor(index),
          zones: zonesForSnapshot(),
          meta: state.meta,
        });
        docs.push(renderChangeReport(report, contextFor(index, to)));
      }
    }

    replace(previewHost, docs);
  }

  function yearSelect(
    id: string,
    value: number,
    onChange: (year: number) => void,
  ): HTMLSelectElement {
    const select = el('select', { id }) as HTMLSelectElement;
    for (const year of controller.state.years) {
      select.appendChild(el('option', { value: String(year), text: String(year) }));
    }
    select.value = String(value);
    select.addEventListener('change', () => {
      onChange(Number(select.value));
      renderOptions();
      renderPreview();
    });
    return select;
  }

  function checkboxList(
    legend: string,
    items: Array<{ id: string; label: string; checked: boolean }>,
    onToggle: (id: string, checked: boolean) => void,
  ): HTMLElement {
    const group = el('fieldset', { class: 'report-fieldset' }, [
      el('legend', { class: 'label', text: legend }),
    ]);
    for (const item of items) {
      const box = el('input', { type: 'checkbox', id: `rb-${legend}-${item.id}` }) as HTMLInputElement;
      box.checked = item.checked;
      box.addEventListener('change', () => {
        onToggle(item.id, box.checked);
        renderOptions();
        renderPreview();
      });
      group.appendChild(el('label', { class: 'switch' }, [box, item.label]));
    }
    return group;
  }

  function renderOptions(): void {
    const state = controller.state;
    const pct = Math.round((state.meta?.lowQualityThreshold ?? LOW_QUALITY_THRESHOLD) * 100);
    const nodes: Node[] = [];

    // ---- report type -----------------------------------------------------
    const typeGroup = el('fieldset', { class: 'report-fieldset' }, [
      el('legend', { class: 'label', text: 'Report type' }),
    ]);
    for (const option of REPORT_TYPES) {
      const radio = el('input', {
        type: 'radio',
        name: 'report-type',
        id: `rt-${option.id}`,
        value: option.id,
      }) as HTMLInputElement;
      radio.checked = type === option.id;
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        type = option.id;
        renderOptions();
        renderPreview();
      });
      typeGroup.appendChild(
        el('label', { class: 'switch report-type-option' }, [
          radio,
          el('span', {}, [
            el('span', { class: 'report-type-label', text: option.label }),
            el('span', { class: 'hint', text: option.summary }),
          ]),
        ]),
      );
    }
    nodes.push(typeGroup);

    // ---- years -----------------------------------------------------------
    if (type === 'status') {
      const year = statusYear ?? state.year;
      const block = el('div', { class: 'report-fieldset' }, [
        el('label', { class: 'label', for: 'rb-status-year', text: 'Status year' }),
        yearSelect('rb-status-year', year, (y) => {
          statusYear = y;
          void controller.loadScenes(y).then(() => {
            if (open) renderPreview();
          });
        }),
        el('p', { class: 'hint', text: seasonLabel(year) }),
      ]);

      // Warn, and offer the nearest good year as one click.
      const probe = snapshotFor(indices[0] ?? 'NDVI');
      if (probe.statusYearIsLowQuality) {
        const warning = el('div', { class: 'report-inline-warning' }, [
          el('strong', { text: 'Low data quality. ' }),
          `At least one zone had under ${pct} % valid pixels in ${year}.`,
        ]);
        if (probe.nearestGoodYear !== null) {
          const swap = el('button', {
            type: 'button',
            class: 'report-swap',
            text: `Use ${probe.nearestGoodYear} instead`,
          });
          swap.addEventListener('click', () => {
            statusYear = probe.nearestGoodYear;
            renderOptions();
            renderPreview();
          });
          warning.append(' ', swap);
        }
        block.appendChild(warning);
      }
      nodes.push(block);
    } else {
      nodes.push(
        el('div', { class: 'report-fieldset' }, [
          el('label', { class: 'label', for: 'rb-from-year', text: 'From year' }),
          yearSelect('rb-from-year', fromYear ?? state.years[0], (y) => {
            fromYear = y;
          }),
          el('label', { class: 'label', for: 'rb-to-year', text: 'To year' }),
          yearSelect('rb-to-year', toYear ?? state.year, (y) => {
            toYear = y;
          }),
        ]),
      );
    }

    // ---- map title override ----------------------------------------------
    const titleField = el('input', {
      type: 'text',
      id: 'rb-map-title',
      placeholder: 'Generated automatically',
    }) as HTMLInputElement;
    titleField.value = mapTitleOverride;
    titleField.addEventListener('input', () => {
      mapTitleOverride = titleField.value;
      renderPreview();
    });
    nodes.push(
      el('div', { class: 'report-fieldset' }, [
        el('label', { class: 'label', for: 'rb-map-title', text: 'Map title' }),
        titleField,
        el('p', {
          class: 'hint',
          text: 'Leave blank to use the title built from the zones, index and years.',
        }),
      ]),
    );

    // ---- index -----------------------------------------------------------
    nodes.push(
      checkboxList(
        'Index',
        REPORTABLE_INDICES.map((i) => ({
          id: i,
          label: i === 'LST' ? 'LST (°C)' : i,
          checked: indices.includes(i),
        })),
        (id, checked) => {
          const index = id as IndexName;
          indices = checked
            ? [...new Set([...indices, index])]
            : indices.filter((i) => i !== index);
        },
      ),
    );

    // ---- zones -----------------------------------------------------------
    nodes.push(
      checkboxList(
        'Zones',
        drawnZones(state).map((z) => ({
          id: z.id,
          label: z.name,
          checked: zoneIds.has(z.id),
        })),
        (id, checked) => {
          if (checked) zoneIds.add(id);
          else zoneIds.delete(id);
        },
      ),
    );

    // ---- sections --------------------------------------------------------
    nodes.push(
      checkboxList(
        'Sections',
        REPORT_SECTIONS.map((s) => ({ id: s.id, label: s.label, checked: sections.has(s.id) })),
        (id, checked) => {
          const section = id as ReportSectionId;
          if (checked) sections.add(section);
          else sections.delete(section);
        },
      ),
    );

    replace(optionsHost, nodes);
  }

  // ---- data package ------------------------------------------------------

  async function downloadPackage(): Promise<void> {
    const state = controller.state;
    const index: IndexName = indices[0] ?? (REPORTABLE_INDICES.includes(state.index) ? state.index : 'NDVI');

    let rows = seriesCache.get(index);
    if (!rows || rows.length === 0) {
      rows = await controller.fetchSeries(index);
      seriesCache.set(index, rows);
    }

    const seriesRows: CsvRow[] = rows.map((r) => ({
      zone_id: r.zoneId,
      year: r.year,
      index: r.index,
      mean: r.mean,
      sd: r.sd,
      valid_pixels: r.validPixels,
      total_pixels: r.totalPixels,
    }));

    if (type === 'status') {
      const snapshot =
        lastSnapshot && lastSnapshot.index === index ? lastSnapshot : snapshotFor(index);
      downloadZip(`kwale_status_${snapshot.statusYear}_${snapshot.index}.zip`, [
        ...packageEntries({
          snapshot,
          scenes: scenesFor(snapshot.statusYear),
          meta: state.meta,
          seriesCsv: toCSV(seriesRows),
        }),
      ]);
      return;
    }

    const from = fromYear ?? state.years[0];
    const to = toYear ?? state.year;
    const change = buildChangeReport({
      index,
      fromYear: from,
      toYear: to,
      rows,
      zones: zonesForSnapshot(),
      meta: state.meta,
    });
    downloadZip(`kwale_change_${from}_${to}_${index}.zip`, [
      ...packageEntries({ change, meta: state.meta, seriesCsv: toCSV(seriesRows) }),
    ]);
  }

  // ---- lifecycle ---------------------------------------------------------

  function openBuilder(detail: OpenReportDetail = {}): void {
    const state = controller.state;
    const defaultIndex: IndexName = REPORTABLE_INDICES.includes(state.index)
      ? state.index
      : 'NDVI';

    if (!open) {
      type = detail.type ?? 'status';
      indices = [defaultIndex];
      const seedRows = seriesFor(defaultIndex);
      statusYear =
        detail.year ?? latestGoodYear(seedRows, defaultIndex) ?? state.year;
      fromYear = state.years[0];
      toYear = state.year;
      zoneIds = new Set(drawnZones(state).map((z) => z.id));
      sections = new Set(REPORT_SECTIONS.filter((s) => s.default).map((s) => s.id));
    } else if (detail.year !== undefined) {
      statusYear = detail.year;
    }

    open = true;
    backdrop.hidden = false;
    document.body.classList.add('is-reporting');

    renderOptions();
    renderPreview();

    void controller.loadScenes(statusYear ?? state.year).then(() => {
      if (open) renderPreview();
    });

    trap = trapFocus(panel, detail.trigger ?? null);
  }

  function closeBuilder(): void {
    if (!open) return;
    open = false;
    backdrop.hidden = true;
    document.body.classList.remove('is-reporting');
    trap?.release();
    trap = null;
    window.dispatchEvent(new CustomEvent('kwale:layout-change'));
  }

  printButton.addEventListener('click', () => window.print());
  dataButton.addEventListener('click', () => void downloadPackage());
  closeButton.addEventListener('click', closeBuilder);
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      closeBuilder();
    }
  });

  window.addEventListener(OPEN_REPORT_EVENT, (event) => {
    openBuilder((event as CustomEvent<OpenReportDetail>).detail ?? {});
  });

  return { element: backdrop, open: openBuilder, close: closeBuilder };
}
