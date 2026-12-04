/**
 * "Recovery" tab — Fig. 2 (forest ratio or CHIRPS annual rainfall), Fig. 3
 * (baseline ratio), and the Sen's slope table.
 */

import { MINING_START_YEAR } from '../config/app';
import { baselineSpec, recoverySpec } from '../charts/specs';
import { createChartFrame } from './ChartFrame';
import type { AppController } from '../state/controller';
import {
  minedZones,
  ratiosForYear,
  slopeTable,
  type SlopeRow,
} from '../state/selectors';
import { formatRatio, formatSlope, formatYear } from '../utils/format';
import { el, replace, swatch } from '../ui/dom';

export function RecoveryTab(controller: AppController): {
  element: HTMLElement;
  render: () => void;
} {
  const figure = createChartFrame(controller, recoverySpec(controller));
  const baselineFigure = createChartFrame(controller, baselineSpec(controller));

  const comparisonHost = el('div', { class: 'table-scroll' });
  const tableHost = el('div', { class: 'table-scroll' });

  const comparisonSection = el('div', { class: 'figure' }, [
    el('span', { class: 'label', text: 'Both measures, selected year' }),
    comparisonHost,
  ]);
  const slopeSection = el('div', { class: 'figure' }, [
    el('span', { class: 'label', text: "Sen's slope since rehabilitation" }),
    tableHost,
  ]);

  const renderTable = () => {
    const rows = slopeTable(controller.state);
    if (rows.length === 0) {
      replace(tableHost, [
        el('p', {
          class: 'empty-state',
          text: 'No mined zone boundary is available, so no trend can be estimated.',
        }),
      ]);
      return;
    }
    replace(tableHost, [slopeTableElement(rows, controller)]);
  };

  const renderComparison = () => {
    const state = controller.state;
    const zones = minedZones(state);
    if (zones.length === 0) {
      replace(comparisonHost, []);
      return;
    }

    const body = el('tbody');
    for (const zone of zones) {
      const { reference, baseline } = ratiosForYear(state, zone.id, state.year);
      const tr = el('tr', {
        class: state.selectedZoneId === zone.id ? 'is-selected' : '',
      });
      tr.append(
        el('td', {}, [swatch(zone.color), zone.name]),
        el('td', { class: 'numeric', text: formatRatio(reference) }),
        el('td', { class: 'numeric', text: formatRatio(baseline) }),
      );
      body.appendChild(tr);
    }

    const captionText =
      state.index === 'LST'
        ? `Both thermal ratio measures for LST in ${state.year}. ` +
          '"vs forest" compares zone LST against the reference forests; "vs baseline" compares ' +
          'against the zone’s own pre-mining LST. Values above 1.0 are warmer than reference and cool toward 1.0 as canopy returns.'
        : `Both recovery measures for ${state.index} in ${state.year}. ` +
          '"vs forest" is Fig. 2, against the reference forests; "vs baseline" is Fig. 3, ' +
          'against the zone’s own pre-mining mean. A zone can sit well below 1.0 ' +
          'against the forests while being at or near 1.0 against its own baseline.';

    replace(comparisonHost, [
      el('table', {}, [
        el('thead', {}, [
          el('tr', {}, [
            el('th', { scope: 'col', text: 'Zone' }),
            el('th', { scope: 'col', class: 'numeric', text: 'vs forest' }),
            el('th', { scope: 'col', class: 'numeric', text: 'vs baseline' }),
          ]),
        ]),
        body,
        el('caption', { text: captionText }),
      ]),
    ]);
  };

  const render = () => {
    const isChirps = controller.state.index === 'CHIRPS';
    figure.render();

    baselineFigure.element.hidden = isChirps;
    comparisonSection.hidden = isChirps;
    slopeSection.hidden = isChirps;

    if (!isChirps) {
      baselineFigure.render();
      renderComparison();
      renderTable();
    }
  };

  const element = el('div', { class: 'tab-panel' }, [
    figure.element,
    baselineFigure.element,
    comparisonSection,
    slopeSection,
  ]);

  return { element, render };
}

const SINCE_MARK: Record<SlopeRow['sinceSource'], string> = {
  recorded: '',
  inferred: '≈',
  undetected: '',
  assumed: '*',
};

function slopeTableElement(rows: SlopeRow[], controller: AppController): HTMLElement {
  const anyInferred = rows.some((row) => row.sinceSource === 'inferred');
  const anyUndetected = rows.some((row) => row.sinceSource === 'undetected');
  const anyAssumed = rows.some((row) => row.sinceSource === 'assumed');
  const index = controller.state.index;

  const body = el('tbody');
  for (const row of rows) {
    const tr = el('tr', {
      class: controller.state.selectedZoneId === row.zoneId ? 'is-selected' : '',
    });
    tr.append(
      el('td', {}, [swatch(row.color), row.zoneName]),
      el('td', {
        class: 'numeric',
        text:
          row.sinceSource === 'undetected'
            ? `${formatYear(row.sinceYear)}†`
            : `${SINCE_MARK[row.sinceSource]}${formatYear(row.sinceYear)}`,
        title:
          row.sinceSource === 'inferred'
            ? 'Inferred from the imagery: first year of sustained recovery'
            : row.sinceSource === 'undetected'
              ? 'No sustained recovery detected yet; the trend runs from the assumed mining start'
              : row.sinceSource === 'assumed'
                ? 'No recorded or inferred year; the assumed mining start is used'
                : 'Recorded in zones.geojson',
      }),
      el('td', { class: 'numeric', text: formatSlope(row.slope, index) }),
      el('td', { class: 'numeric', text: String(row.n) }),
    );
    body.appendChild(tr);
  }

  return el('table', {}, [
    el('thead', {}, [
      el('tr', {}, [
        el('th', { scope: 'col', text: 'Zone' }),
        el('th', { scope: 'col', class: 'numeric', text: 'Since' }),
        el('th', { scope: 'col', class: 'numeric', text: `Δ ${index} / yr` }),
        el('th', { scope: 'col', class: 'numeric', text: 'n' }),
      ]),
    ]),
    body,
    el('caption', {
      text:
        `Sen's slope of mean ${index} per year, computed from each zone's rehabilitation year onwards; ` +
        'n is the number of years with valid data.' +
        (anyInferred
          ? ' ≈ marks a start year inferred from the imagery (the first year of sustained' +
            ' recovery) because zones.geojson records no rehabilitation year.'
          : '') +
        (anyUndetected
          ? ` † no sustained recovery detected yet, so the trend runs from the assumed` +
            ` mining start (${MINING_START_YEAR}) and is a disturbance trend, not a recovery rate.`
          : '') +
        (anyAssumed
          ? ` * no recorded or inferred year, so the assumed mining start (${MINING_START_YEAR}) is used.`
          : ''),
    }),
  ]);
}
