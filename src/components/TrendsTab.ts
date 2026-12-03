/**
 * "Trends" tab - Fig. 1, mean index per zone over time.
 *
 * The chart itself is a ChartSpec rendered by ChartFrame, so it gets the
 * crosshair, legend toggles, keyboard handling and the enlarge view.
 */

import { trendsSpec } from '../charts/specs';
import type { AppController } from '../state/controller';
import { el } from '../ui/dom';
import { createChartFrame } from './ChartFrame';

export function TrendsTab(controller: AppController): { element: HTMLElement; render: () => void } {
  const frame = createChartFrame(controller, trendsSpec(controller));
  const element = el('div', { class: 'tab-panel' }, [frame.element]);
  return { element, render: frame.render };
}
