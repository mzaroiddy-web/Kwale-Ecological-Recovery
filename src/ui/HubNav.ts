import { PARAMETERS, IndexKey } from '../config/indices';

export type HubTab = 'hub' | IndexKey | 'forecast' | 'report';

export function renderHubNav(
  container: HTMLElement,
  onSelect: (tab: HubTab) => void
) {
  container.innerHTML = `
    <header class="app-header">
      <button type="button" class="brand-btn" data-tab="hub">
        <h1>Kwale Ecological Recovery Hub</h1>
        <p>Base Titanium Mineral Sands &middot; Landsat &amp; CHIRPS</p>
      </button>
      <nav class="primary-nav" aria-label="Primary Views">
        <button type="button" class="nav-tab active" data-tab="hub">Overview Hub</button>
        ${Object.values(PARAMETERS)
          .map(
            (p) => `
          <button type="button" class="nav-tab" data-tab="${p.key}">
            <span class="tab-dot ${p.key.toLowerCase()}"></span>
            ${p.code}
          </button>`
          )
          .join('')}
        <button type="button" class="nav-tab" data-tab="forecast">
          <span class="tab-dot forecast"></span>
          Forecast (2027–2035)
        </button>
        <button type="button" class="nav-tab" data-tab="report">Report</button>
      </nav>
    </header>
  `;

  container.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]');
    if (!btn) return;
    const tab = btn.dataset.tab as HubTab;
    container.querySelectorAll('.nav-tab').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-tab') === tab);
    });
    onSelect(tab);
  });
}
