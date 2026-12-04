/**
 * Application entry point: build the Hub & Dashboard shell, wire to one controller, load.
 */

import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/leaflet.css';
import './styles/onboarding.css';
import './styles/report.css';
import './styles/hub.css';

import { AnalysisPanel } from './components/AnalysisPanel';
import { ControlRail } from './components/ControlRail';
import { Header } from './components/Header';
import { MapRegion } from './components/MapRegion';
import { MethodsDrawer } from './components/MethodsDrawer';
import { createOnboarding } from './components/Onboarding';
import { createReportBuilder } from './components/ReportBuilder';
import { IndexKey } from './config/indices';
import { createIndexService } from './services';
import { loadChirpsData } from './services/chirps';
import { AppController } from './state/controller';
import { renderHubNav, HubTab } from './ui/HubNav';
import { HubView } from './ui/HubView';

function mount(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app container is missing from index.html');

  const controller = new AppController(createIndexService());

  // 1. Top Hub Navigation
  const navHost = document.createElement('div');
  navHost.id = 'hubNav';

  // 2. Hub Landing View (4-parameter portal cards + CHIRPS/summary overview)
  const hubSection = HubView({
    onLaunch: (tab) => switchTab(tab),
  });

  // 3. Existing Dashboard Shell (Header + ControlRail + MapRegion + AnalysisPanel)
  const dashboardShell = document.createElement('div');
  dashboardShell.id = 'dashboardView';
  dashboardShell.className = 'dashboard-shell view-hidden';
  dashboardShell.append(
    Header(controller),
    ControlRail(controller),
    MapRegion(controller),
    AnalysisPanel(controller),
  );

  root.append(navHost, hubSection, dashboardShell);

  // Overlays remain siblings of .app so print styles don't hide the report.
  const reportBuilder = createReportBuilder(controller);
  document.body.append(
    ...MethodsDrawer(controller),
    ...createOnboarding(controller).elements,
    reportBuilder.element,
  );

  function switchTab(tab: HubTab): void {
    // Sync active state on top nav buttons
    navHost.querySelectorAll('.nav-tab').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-tab') === tab);
    });

    if (tab === 'report') {
      // Open your existing report builder overlay
      if ('open' in reportBuilder && typeof reportBuilder.open === 'function') {
        reportBuilder.open();
      } else {
        controller.setReportOpen?.(true);
      }
      return;
    }

    if (tab === 'hub') {
      document.body.setAttribute('data-param', 'hub');
      hubSection.classList.remove('view-hidden');
      dashboardShell.classList.add('view-hidden');
      return;
    }

    // Switch to NDVI / SAVI / LST / CHIRPS dashboard
    document.body.setAttribute('data-param', tab.toLowerCase());
    hubSection.classList.add('view-hidden');
    dashboardShell.classList.remove('view-hidden');

    // Update controller index (cast until controller state type includes LST & CHIRPS)
    if (typeof (controller as unknown as { setIndex?: (i: IndexKey) => void }).setIndex === 'function') {
      (controller as unknown as { setIndex: (i: IndexKey) => void }).setIndex(tab);
    }

    // Force MapLibre to recalculate canvas dimensions after unhiding #dashboardView
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  }

  renderHubNav(navHost, switchTab);

  // Escape closes the drawer and the info card from anywhere.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (controller.state.methodsOpen) controller.setMethodsOpen(false);
    else if (controller.state.infoCardOpen) controller.closeInfoCard();
  });

  // Load CHIRPS rainfall anomalies alongside the main index service
  void loadChirpsData()
    .then((chirps) => {
      hubSection.dispatchEvent(new CustomEvent('chirps:loaded', { detail: chirps }));
    })
    .catch((err) => console.warn('CHIRPS data not loaded yet:', err));

  void controller.init();
}

mount();
