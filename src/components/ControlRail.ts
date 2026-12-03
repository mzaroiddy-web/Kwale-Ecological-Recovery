/**
 * Left control rail: index, year, compare, zones.
 */

import type { AppController } from '../state/controller';
import { el } from '../ui/dom';
import { CompareControl } from './CompareControl';
import { IndexToggle } from './IndexToggle';
import { YearSelector } from './YearSelector';
import { ZoneList } from './ZoneList';

export function ControlRail(controller: AppController): HTMLElement {
  return el(
    'aside',
    { class: 'control-rail', 'aria-label': 'Analysis controls' },
    [
      IndexToggle(controller),
      YearSelector(controller),
      CompareControl(controller),
      ZoneList(controller),
    ],
  );
}
