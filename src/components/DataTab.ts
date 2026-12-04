/**
 * "Data" tab — the full table behind the figures, with a CSV export.
 *
 * Exports made while the sample service is active carry a
 * "source: sample data" header line, so a downloaded file can never be
 * mistaken for real measurements.
 */

import { LOW_QUALITY_THRESHOLD, YEAR_END, YEAR_START, seasonWindowLabel } from '../config/app';
import type { ChirpsRow } from '../services/chirps';
import type { IndexName } from '../services/IndexService';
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

const CHIRPS_COLUMNS = ['year', 'rainfall_mm', 'climatology_mm', 'anomaly_pct', 'regime'];

export function DataTab(controller: AppController): { element: HTMLElement; render: () => void } {
  const tableHost = el('div', { class: 'table-scroll' });
  const countLabel = el('span', { class: 'hint' });

  const exportButton = el('button', { type: 'button', text: 'Export CSV' });
  exportButton.addEventListener('click', () => {
    const state = controller.state;

    if (state.index === 'CHIRPS') {
      const rows = state.chirpsRows;
      const first = rows[0]?.year ?? state.years[0] ?? YEAR_START;
      const last = rows[rows.length - 1]?.year ?? state.years[state.years.length - 1] ?? YEAR_END;
      const csv = toCSV(chirpsCsvRows(rows), {
        columns: CHIRPS_COLUMNS,
        headerLines: chirpsHeaderLines(controller, first, last),
      });
      downloadCSV(`kwale_chirps_rainfall_${first}_${last}.csv`, csv);
      return;
    }

    const first = state.years[0] ?? YEAR_START;
    const last = state.years[state.years.length - 1] ?? YEAR_END;
    const rows = dataTableRows(state);
    const csv = toCSV(csvRows(rows), {
      columns: COLUMNS,
      headerLines: headerLines(controller, first, last),
    });
    const filename = `kwale_${state.index.toLowerCase()}_zonal_${first}_${last}${
      state.isSample ? '_sample' : ''
    }.csv`;
    downloadCSV(filename, csv);
  });

  const render = () => {
    const state = controller.state;

    if (state.index === 'CHIRPS') {
      const rows = state.chirpsRows;
      const first = rows[0]?.year ?? state.years[0] ?? YEAR_START;
      const last = rows[rows.length - 1]?.year ?? state.years[state.years.length - 1] ?? YEAR_END;

      countLabel.textContent =
        rows.length === 0
          ? 'No CHIRPS rainfall records loaded.'
          : `${rows.length} years · CHIRPS v2.0 · ${first}–${last}`;
      exportButton.disabled = rows.length === 0;

      if (rows.length === 0) {
        replace(tableHost, [
          el('p', {
            class: 'empty-state',
            text:
              state.chirpsStatus === 'loading'
                ? 'Loading CHIRPS annual rainfall records…'
                : state.chirpsError
                  ? `CHIRPS unavailable: ${state.chirpsError}`
                  : 'Run the Earth Engine workflow to generate public/data/chirps.json.',
          }),
        ]);
        return;
      }

      replace(tableHost, [chirpsTableElement(rows, controller)]);
      return;
    }

    const rows = dataTableRows(state);
    const first = state.years[0] ?? YEAR_START;
    const last = state.years[state.years.length - 1] ?? YEAR_END;

    countLabel.textContent =
      rows.length === 0
        ? 'No rows: no zone boundary delivered yet.'
        : `${rows.length} rows · ${state.index} · ${first}–${last}`;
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

function headerLines(controller: AppController, first: number, last: number): string[] {
  const state = controller.state;
  const unitNote =
    state.index === 'LST'
      ? 'units: mean and sd are degrees Celsius (°C); valid_percent is a percentage'
      : 'units: index values are unitless; valid_percent is a percentage';

  const lines = [
    `source: ${state.isSample ? 'sample data' : 'Landsat C2 L2 via Google Earth Engine'}`,
    `index: ${state.index}`,
    `season: ${seasonWindowLabel()} (dry season composite, median)`,
    `years: ${first}-${last}`,
    unitNote,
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

function chirpsHeaderLines(controller: AppController, first: number, last: number): string[] {
  const [b0, b1] = controller.state.chirpsBaselineYears;
  return [
    'source: UCSB-CHG/CHIRPS/DAILY via Google Earth Engine',
    `years: ${first}-${last}`,
    `baseline: ${b0}-${b1} WMO climatology`,
    'units: rainfall_mm and climatology_mm in millimetres; anomaly_pct in percent',
    `exported: ${new Date().toISOString()}`,
  ];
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

function chirpsCsvRows(rows: ChirpsRow[]): CsvRow[] {
  return rows.map((row) => ({
    year: row.year,
    rainfall_mm: row.rainfallMm,
    climatology_mm: row.climMm,
    anomaly_pct: row.anomalyPct,
    regime: row.regime,
  }));
}

function chirpsTableElement(rows: ChirpsRow[], controller: AppController): HTMLElement {
  const [b0, b1] = controller.state.chirpsBaselineYears;
  const body = el('tbody');

  for (const row of rows) {
    const sign = row.anomalyPct > 0 ? '+' : '';
    const tr = el('tr', {
      class: controller.state.year === row.year ? 'is-selected' : '',
    });
    tr.append(
      el('td', { class: 'numeric', text: formatYear(row.year) }),
      el('td', { class: 'numeric', text: `${row.rainfallMm.toFixed(1)} mm` }),
      el('td', { class: 'numeric', text: `${row.climMm.toFixed(1)} mm` }),
      el('td', { class: 'numeric', text: `${sign}${row.anomalyPct.toFixed(1)} %` }),
      el('td', { text: row.regime }),
    );
    body.appendChild(tr);
  }

  return el('table', {}, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', { scope: 'col', class: 'numeric', text: 'Year' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Rainfall' }),
        el('th', { scope: 'col', class: 'numeric', text: `${b0}–${b1} Mean` }),
        el('th', { scope: 'col', class: 'numeric', text: 'Anomaly' }),
        el('th', { scope: 'col', text: 'Regime' }),
      ]),
    ]),
    body,
    el('caption', {
      text: `Annual CHIRPS v2.0 rainfall totals and percentage anomalies against the ${b0}–${b1} study-area climatology.`,
    }),
  ]);
}

function tableElement(rows: DataTableRow[], controller: AppController): HTMLElement {
  const index = controller.state.index as IndexName;
  const pct = Math.round((controller.state.meta?.lowQualityThreshold ?? LOW_QUALITY_THRESHOLD) * 100);
  const body = el('tbody');

  for (const row of rows) {
    const tr = el('tr', {
      class: controller.state.selectedZoneId === row.zoneId ? 'is-selected' : '',
    });
    tr.append(
      el('td', {}, [swatch(row.color), row.zoneName]),
      el('td', { class: 'numeric', text: formatYear(row.year) }),
      el('td', { text: row.index }),
      el('td', { class: 'numeric', text: formatIndex(row.mean, index) }),
      el('td', { class: 'numeric', text: formatIndex(row.sd, index) }),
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
        `cloud rule and the water mask; rows under ${pct} % valid pixels are flagged "low". ` +
        'Scene counts populate once a year’s scene list has been loaded.',
    }),
  ]);
}
