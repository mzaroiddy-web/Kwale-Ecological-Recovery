import { PARAMETERS, IndexKey } from '../config/indices';
import { ChirpsData } from '../services/chirps';
import { HubTab } from './HubNav';

export interface HubViewProps {
  onLaunch: (tab: HubTab) => void;
}

export function HubView({ onLaunch }: HubViewProps): HTMLElement {
  const section = document.createElement('section');
  section.id = 'hubView';
  section.className = 'hub-container';

  section.innerHTML = `
    <div class="hero-card">
      <span class="hero-eyebrow">Kwale Mineral Sands &middot; Spatial Ecological Monitoring</span>
      <h2>Tracking Post-Mining Dune Rehabilitation &amp; Microclimate Recovery</h2>
      <p>
        Explore multi-epoch Landsat vegetation indices, Land Surface Temperature (LST &deg;C),
        and CHIRPS rainfall anomalies across rehabilitated dune blocks and reference coastal forests.
      </p>
      <div class="hero-actions">
        ${Object.values(PARAMETERS)
          .map(
            (p) => `
          <button type="button" class="hero-cta ${p.key.toLowerCase()}" data-launch="${p.key}">
            Open ${p.code} Dashboard &rarr;
          </button>`
          )
          .join('')}
      </div>
    </div>

    <div class="param-portal-grid">
      ${Object.values(PARAMETERS)
        .map(
          (p) => `
        <article class="portal-card ${p.key.toLowerCase()}">
          <div>
            <h3>${p.code} &mdash; ${p.label}</h3>
            <div class="portal-formula">${p.formula}</div>
            <p>${p.description}</p>
          </div>
          <button type="button" class="portal-launch-btn" data-launch="${p.key}">
            Launch ${p.code} Tab &rarr;
          </button>
        </article>`
        )
        .join('')}
    </div>

    <div class="info-panel" id="hubChirpsSummary">
      <strong>CHIRPS Hydroclimatic Context:</strong>
      <span id="hubChirpsLatest">Loading 1991&ndash;2020 rainfall baseline...</span>
    </div>
  `;

  section.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-launch]');
    if (!btn) return;
    onLaunch(btn.dataset.launch as IndexKey);
  });

  section.addEventListener('chirps:loaded', (e) => {
    const data = (e as CustomEvent<ChirpsData>).detail;
    const latest = data?.rows?.[data.rows.length - 1];
    const target = section.querySelector('#hubChirpsLatest');
    if (latest && target) {
      const sign = latest.anomalyPct >= 0 ? '+' : '';
      target.textContent = `${latest.year}: ${latest.rainfallMm} mm (${sign}${latest.anomalyPct}% vs. ${data.baselineYears[0]}–${data.baselineYears[1]} baseline · ${latest.regime})`;
    }
  });

  return section;
}
