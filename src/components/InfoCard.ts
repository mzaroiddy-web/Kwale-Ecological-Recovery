/**
 * Zone info card. A plain DOM panel over the map, not a Leaflet popup, so it
 * can be styled with the design tokens, reached by keyboard and read by screen
 * readers.
 *
 * Shows mean ± SD and the valid-pixel share for the selected index and year,
 * plus the comparison year while compare mode is on.
 */

import { seasonLabel } from '../config/app';
import { ZONE_TYPE_LABEL } from '../config/zones';
import type { StatRow } from '../services/IndexService';
import type { AppController } from '../state/controller';
import { isLowQuality, statRow, zoneView } from '../state/selectors';
import { MISSING, formatArea, formatCount, formatFraction, formatMeanSd, formatYear, validFraction } from '../utils/format';
import { el, replace, swatch } from '../ui/dom';

export function InfoCard(controller: AppController): HTMLElement {
  const title = el('span', { class: 'info-card-title' });
  const close = el('button', {
    type: 'button',
    class: 'info-close',
    'aria-label': 'Close zone details',
    text: '×',
  });
  close.addEventListener('click', () => controller.closeInfoCard());

  const body = el('div', { class: 'info-body' });

  const card = el(
    'div',
    {
      class: 'info-card',
      role: 'region',
      'aria-label': 'Zone details',
      tabindex: '-1',
    },
    [el('div', { class: 'info-card-head' }, [title, close]), body],
  );
  card.hidden = true;

  card.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      controller.closeInfoCard();
    }
  });

  const sync = () => {
    const state = controller.state;
    const zone = zoneView(state, state.selectedZoneId);
    const open = state.infoCardOpen && zone !== null && zone.drawn;
    card.hidden = !open;
    if (!open || !zone) return;

    replace(title, [swatch(zone.color), zone.name]);

    const primary = statRow(state.statsRows, zone.id, state.year);
    const compareRow = state.compare
      ? statRow(state.compareStatsRows, zone.id, state.compareYear)
      : null;

    const rows: Array<[string, Node | string]> = [
      ['Type', ZONE_TYPE_LABEL[zone.type]],
      ['Area', formatArea(zone.areaHa)],
      ['Rehabilitated', zone.rehabYear === null ? MISSING : formatYear(zone.rehabYear)],
      [`${state.index} ${seasonLabel(state.year)}`, meanNode(primary, state.statsStatus)],
      ['Valid pixels', validNode(primary)],
    ];

    if (compareRow || state.compare) {
      rows.push([
        `${state.index} ${seasonLabel(state.compareYear)}`,
        meanNode(compareRow, state.compareStatsStatus),
      ]);
      rows.push(['Valid pixels', validNode(compareRow)]);
    }

    const list = el('dl', { class: 'info-rows' });
    for (const [term, definition] of rows) {
      list.appendChild(el('dt', { text: term }));
      list.appendChild(el('dd', {}, [definition]));
    }

    const children: Node[] = [list];
    if (isLowQuality(primary)) {
      children.push(
        el('p', { class: 'quality-flag', text: 'Low data quality: under 70 % valid pixels' }),
      );
    }
    replace(body, children);
  };

  controller.store.watch((s) => s.selectedZoneId, sync);
  controller.store.watch((s) => s.infoCardOpen, sync);
  controller.store.watch((s) => s.statsRows, sync);
  controller.store.watch((s) => s.compareStatsRows, sync);
  controller.store.watch((s) => s.statsStatus, sync);
  controller.store.watch((s) => s.index, sync);
  controller.store.watch((s) => s.year, sync);
  controller.store.watch((s) => s.compare, sync);
  controller.store.watch((s) => s.compareYear, sync);
  controller.store.watch((s) => s.zoneFeatures, sync);
  sync();

  return card;
}

function meanNode(row: StatRow | null, status: string): Node {
  if (!row) {
    return document.createTextNode(status === 'loading' ? 'computing…' : MISSING);
  }
  return document.createTextNode(formatMeanSd(row.mean, row.sd));
}

function validNode(row: StatRow | null): Node {
  if (!row) return document.createTextNode(MISSING);
  const fraction = validFraction(row.validPixels, row.totalPixels);
  return document.createTextNode(
    `${formatFraction(fraction)} (${formatCount(row.validPixels)} of ${formatCount(row.totalPixels)})`,
  );
}
