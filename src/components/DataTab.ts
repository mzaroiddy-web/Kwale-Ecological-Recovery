/**
 * "Data" tab — the full table behind the figures, with a CSV export.
 *
 * Exports made while the sample service is active carry a
 * "source: sample data" header line, so a downloaded file can never be
 * mistaken for real measurements.
 */

import { YEAR_END, YEAR_START, seasonWindowLabel } from '../config/app';
import type { AppController } from '../state/controller';
import { dataTableRows, type DataTableRow } from '../state/selectors';
import { downloadCSV, toCSV, type CsvRow } from '../utils/csv';
import { formatCount, formatFraction, formatIndex, formatYear } from '../utils/format';
import { el, replace, swatch } from '../ui/dom';

const COLUMNS = [
  'zone_id',
  'zone_name',
  'zone_type',
  'year',
  'index',
  'mean',
  'sd',
  'valid_pixels',
  'total_pixels',
  'valid_percent',
  'scenes_used',
  'low_data_quality',
];

export function DataTab(controller: AppController): { element: HTMLElement; render: () => void } {
  const tableHost = el('div', { class: 'table-scroll' });
  const countLabel = el('span', { class: 'hint' });

  const exportButton = el('button', { type: 'button', text: 'Export CSV' });
  exportButton.addEventListener('click', () => {
    const state = controller.state;
    const rows = dataTableRows(state);
    const csv = toCSV(csvRows(rows), {
      columns: COLUMNS,
      headerLines: headerLines(controller),
    });
    const filename = `kwale_${state.index.toLowerCase()}_zonal_${YEAR_START}_${YEAR_END}${
      state.isSample ? '_sample' : ''
    }.csv`;
    downloadCSV(filename, csv);
  });

  const render = () => {
    const state = controller.state;
    const rows = dataTableRows(state);

    countLabel.textContent =
      rows.length === 0
        ? 'No rows: no zone boundary delivered yet.'
        : `${rows.length} rows · ${state.index} · ${YEAR_START}–${YEAR_END}`;
    exportButton.disabled = rows.length === 0;

    if (rows.length === 0) {
      replace(tableHost, [
        el('p', {
          class: 'empty-state',
          text:
            state.seriesStatus === 'loading'
              ? 'Computing the series in Earth Engine…'
              : state.seriesStatus === 'error'
                ? `Series unavailable: ${state.seriesError ?? 'request failed'}`
                : 'Pending zones are listed in the control rail but carry no statistics.',
        }),
      ]);
      return;
    }

    replace(tableHost, [tableElement(rows, controller)]);
  };

  const element = el('div', { class: 'tab-panel' }, [
    el('div', { class: 'table-actions' }, [exportButton, countLabel]),
    tableHost,
  ]);

  return { element, render };
}

function headerLines(controller: AppController): string[] {
  const state = controller.state;
  const lines = [
    `source: ${state.isSample ? 'sample data' : 'Landsat via Google Earth Engine'}`,
    `index: ${state.index}`,
    `season: ${seasonWindowLabel()} (dry season composite, median)`,
    `years: ${YEAR_START}-${YEAR_END}`,
    'units: index values are unitless; valid_percent is a percentage',
    `exported: ${new Date().toISOString()}`,
  ];
  if (state.isSample) {
    lines.splice(1, 0, 'warning: synthetic values from the mock service, not measurements');
  }
  if (state.meta) {
    lines.push(`collection: ${state.meta.collection.join(' ')}`);
    lines.push(`cloud rule: ${state.meta.cloudRule}`);
  }
  return lines;
}

function csvRows(rows: DataTableRow[]): CsvRow[] {
  return rows.map((row) => ({
    zone_id: row.zoneId,
    zone_name: row.zoneName,
    zone_type: row.type,
    year: row.year,
    index: row.index,
    mean: row.mean === null ? null : Number(row.mean.toFixed(6)),
    sd: row.sd === null ? null : Number(row.sd.toFixed(6)),
    valid_pixels: row.validPixels,
    total_pixels: row.totalPixels,
    valid_percent:
      row.validFraction === null ? null : Number((row.validFraction * 100).toFixed(1)),
    scenes_used: row.scenesUsed,
    low_data_quality: row.lowQuality ? 'yes' : 'no',
  }));
}

function tableElement(rows: DataTableRow[], controller: AppController): HTMLElement {
  const body = el('tbody');

  for (const row of rows) {
    const tr = el('tr', {
      class: controller.state.selectedZoneId === row.zoneId ? 'is-selected' : '',
    });
    tr.append(
      el('td', {}, [swatch(row.color), row.zoneName]),
      el('td', { class: 'numeric', text: formatYear(row.year) }),
      el('td', { text: row.index }),
      el('td', { class: 'numeric', text: formatIndex(row.mean) }),
      el('td', { class: 'numeric', text: formatIndex(row.sd) }),
      el('td', { class: 'numeric' }, [
        document.createTextNode(formatCount(row.validPixels)),
        row.lowQuality ? el('span', { class: 'flag-low', text: ' low' }) : null,
      ]),
      el('td', { class: 'numeric', text: formatFraction(row.validFraction) }),
      el('td', { class: 'numeric', text: row.scenesUsed === null ? '—' : String(row.scenesUsed) }),
    );
    body.appendChild(tr);
  }

  return el('table', {}, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', { scope: 'col', text: 'Zone' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Year' }),
        el('th', { scope: 'col', text: 'Index' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Mean' }),
        el('th', { scope: 'col', class: 'numeric', text: 'SD' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Valid px' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Valid %' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Scenes' }),
      ]),
    ]),
    body,
    el('caption', {
      text:
        'Zonal statistics behind Fig. 1 and Fig. 2. "Valid px" counts unmasked pixels after the ' +
        'cloud rule and the water mask; rows under 70 % valid pixels are flagged "low". ' +
        'Scene counts come from /api/scenes and are blank until that year has been requested.',
    }),
  ]);
}
