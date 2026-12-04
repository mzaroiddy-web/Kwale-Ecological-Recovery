import { forecastChart } from '../charts/forecast';
import { describeChirpsScenario, getParamConfig } from '../services/forecast';
import type { IndexName } from '../services/IndexService';
import type { AppController } from '../state/controller';
import { forecastViewModel } from '../state/selectors';

export interface ForecastPanelHandle {
  el: HTMLElement;
  render(): void;
  destroy(): void;
}

const HORIZON_YEARS = [2030, 2032, 2035] as const;

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createForecastPanel(controller: AppController): ForecastPanelHandle {
  const el = document.createElement('section');
  el.id = 'forecastView';
  el.className = 'forecast-panel view-hidden';
  el.setAttribute('aria-label', 'Ecological Recovery Forecast');

  el.innerHTML = `
    <div class="forecast-controls">
      <label class="fc-control">
        <span>Parameter</span>
        <select data-fc="index">
          <option value="NDVI">NDVI (Canopy Vigor)</option>
          <option value="SAVI">SAVI (Soil-Adjusted Cover)</option>
          <option value="LST">LST (°C Surface Temp)</option>
          <option value="CHIRPS">CHIRPS Rainfall Anomaly (%)</option>
        </select>
      </label>

      <label class="fc-control">
        <span>Forecast Horizon</span>
        <select data-fc="horizon">
          <option value="2030">2030</option>
          <option value="2032">2032</option>
          <option value="2035" selected>2035</option>
        </select>
      </label>

      <label class="fc-control">
        <span>Focus Series (95% PI)</span>
        <select data-fc="zone">
          <option value="__REHAB_MEAN__" selected>Rehabilitated Dunes Mean</option>
        </select>
      </label>

      <div class="fc-control fc-control--wide">
        <label>
          CHIRPS Rainfall Scenario: <strong data-fc="chirps-label">0% (Near Normal)</strong>
        </label>
        <input type="range" data-fc="chirps" min="-30" max="35" step="5" value="0" />
        <div class="fc-presets">
          <button type="button" data-chirps="-25">Drought (−25%)</button>
          <button type="button" data-chirps="-15">Dry (−15%)</button>
          <button type="button" data-chirps="0" class="active">Normal (0%)</button>
          <button type="button" data-chirps="20">El Niño (+20%)</button>
        </div>
      </div>
    </div>

    <div class="fc-kpis" data-fc="kpis"></div>
    <div class="fc-chart-host" data-fc="chart"></div>

    <div class="fc-table-wrap">
      <table class="stats-table">
        <thead>
          <tr>
            <th>Management Zone</th>
            <th>Latest Observed</th>
            <th data-fc="horizon-col">Projected 2035</th>
            <th>Annual Rate</th>
            <th>Est. 90% Parity</th>
            <th>Est. 100% Parity</th>
            <th>Stewardship Outlook</th>
          </tr>
        </thead>
        <tbody data-fc="tbody"></tbody>
      </table>
    </div>
  `;

  const indexEl = el.querySelector<HTMLSelectElement>('[data-fc="index"]')!;
  const horizonEl = el.querySelector<HTMLSelectElement>('[data-fc="horizon"]')!;
  const zoneEl = el.querySelector<HTMLSelectElement>('[data-fc="zone"]')!;
  const chirpsEl = el.querySelector<HTMLInputElement>('[data-fc="chirps"]')!;
  const chirpsLabelEl = el.querySelector<HTMLElement>('[data-fc="chirps-label"]')!;
  const presetBtns = el.querySelectorAll<HTMLButtonElement>('[data-chirps]');
  const kpisEl = el.querySelector<HTMLElement>('[data-fc="kpis"]')!;
  const chartHost = el.querySelector<HTMLElement>('[data-fc="chart"]')!;
  const horizonCol = el.querySelector<HTMLElement>('[data-fc="horizon-col"]')!;
  const tbody = el.querySelector<HTMLTableSectionElement>('[data-fc="tbody"]')!;

  function render(): void {
    const state = controller.state;
    indexEl.value = state.index;

    const horizonYear = Number(horizonEl.value);
    const chirpsScenario = Number(chirpsEl.value);
    chirpsLabelEl.textContent = describeChirpsScenario(chirpsScenario);

    const vm = forecastViewModel(state, {
      horizonYear,
      focusZoneId: zoneEl.value,
      chirpsScenario,
    });

    if (!vm) {
      kpisEl.innerHTML = '';
      chartHost.innerHTML = '<p class="empty-note">Loading multi-epoch series data…</p>';
      tbody.innerHTML = '';
      return;
    }

    // Keep horizon span labels accurate as new seasons are added.
    HORIZON_YEARS.forEach((yr, i) => {
      const opt = horizonEl.options[i];
      if (!opt) return;
      const span = Math.max(0, yr - vm.lastHistYear);
      opt.textContent = `${yr} (${span} yr${span === 1 ? '' : 's'})`;
    });

    // Populate zone dropdown once mined zones are loaded; disable for study-area CHIRPS.
    if (zoneEl.options.length <= 1 && vm.availableZones.length > 0) {
      for (const z of vm.availableZones) {
        const opt = document.createElement('option');
        opt.value = z.id;
        opt.textContent = z.name;
        zoneEl.appendChild(opt);
      }
    }
    zoneEl.disabled = vm.index === 'CHIRPS';
    if (zoneEl.value !== vm.focusZoneId) {
      zoneEl.value = vm.focusZoneId;
    }

    const cfg = getParamConfig(vm.index);
    const fmt = (val: number | null) =>
      val === null ? '—' : `${val.toFixed(cfg.decimals)}${cfg.unit}`;

    const delta =
      vm.lastObserved !== null && vm.projectedHorizon !== null
        ? vm.projectedHorizon - vm.lastObserved
        : null;
    const deltaStr =
      delta !== null
        ? `${delta >= 0 ? '+' : ''}${delta.toFixed(cfg.decimals)}${cfg.unit} vs. ${vm.lastHistYear}`
        : '—';

    kpisEl.innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">${vm.lastHistYear} Observed (${escapeHtml(vm.focusZoneName)})</div>
        <div class="kpi-value">${fmt(vm.lastObserved)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Projected ${horizonYear} (${vm.index})</div>
        <div class="kpi-value">${fmt(vm.projectedHorizon)}</div>
        <div class="kpi-sub">${deltaStr}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">${vm.index === 'CHIRPS' ? 'Climatology Normal' : `Forest Benchmark (${vm.index})`}</div>
        <div class="kpi-value">${fmt(vm.benchmark)}</div>
        <div class="kpi-sub">${vm.index === 'CHIRPS' ? '1991–2020 baseline' : 'Reference forests mean'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Est. 90% Forest Parity</div>
        <div class="kpi-value">${escapeHtml(vm.forecast.parity90)}</div>
        <div class="kpi-sub">100% Parity: ${escapeHtml(vm.forecast.parity100)}</div>
      </div>
    `;

    const width = Math.max(320, chartHost.clientWidth || 680);
    chartHost.replaceChildren(
      forecastChart({
        index: vm.index,
        zoneName: vm.focusZoneName,
        observed: vm.observed,
        forecast: vm.forecast.points,
        benchmark: vm.benchmark,
        width,
      }),
    );

    horizonCol.textContent = `Projected ${horizonYear}`;
    tbody.innerHTML = vm.parityRows
      .map((row) => {
        const rateStr = `${row.annualRate >= 0 ? '+' : ''}${row.annualRate.toFixed(cfg.decimals)}${cfg.unit}/yr`;
        return `
          <tr class="${row.isCohort ? 'is-cohort-row' : ''}">
            <td><strong>${escapeHtml(row.zoneName)}</strong></td>
            <td>${fmt(row.lastObserved)}</td>
            <td><strong>${fmt(row.projectedHorizon)}</strong></td>
            <td>${rateStr}</td>
            <td><strong>${escapeHtml(row.parity90)}</strong></td>
            <td>${escapeHtml(row.parity100)}</td>
            <td><span class="parity-badge ${row.status}">${escapeHtml(row.statusLabel)}</span></td>
          </tr>
        `;
      })
      .join('');
  }

  const renderIfVisible = (): void => {
    if (!el.classList.contains('view-hidden')) render();
  };

  indexEl.addEventListener('change', () => {
    controller.setIndex(indexEl.value as IndexName);
  });
  horizonEl.addEventListener('change', render);
  zoneEl.addEventListener('change', render);
  chirpsEl.addEventListener('input', () => {
    const val = Number(chirpsEl.value);
    presetBtns.forEach((b) => b.classList.toggle('active', Number(b.dataset.chirps) === val));
    render();
  });
  presetBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      chirpsEl.value = btn.dataset.chirps ?? '0';
      presetBtns.forEach((b) => b.classList.toggle('active', b === btn));
      render();
    });
  });

  const unsubs = [
    controller.store.watch((s) => s.index, renderIfVisible),
    controller.store.watch((s) => s.seriesRows, renderIfVisible),
    controller.store.watch((s) => s.chirpsRows, renderIfVisible),
    controller.store.watch((s) => s.chirpsStatus, renderIfVisible),
    controller.store.watch((s) => s.years, renderIfVisible),
    controller.store.watch((s) => s.zoneFeatures, renderIfVisible),
    controller.store.watch((s) => s.meta, renderIfVisible),
  ];

  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(renderIfVisible)
      : null;
  ro?.observe(chartHost);

  return {
    el,
    render,
    destroy: () => {
      ro?.disconnect();
      for (const unsub of unsubs) unsub();
    },
  };
}
