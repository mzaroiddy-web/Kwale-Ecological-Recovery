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
import { createForecastPanel } from './components/forecastPanel';
import { Header } from './components/Header';
import { MapRegion } from './components/MapRegion';
import { MethodsDrawer } from './components/MethodsDrawer';
import { createOnboarding } from './components/Onboarding';
import { createReportBuilder } from './components/ReportBuilder';
import { IndexKey } from './config/indices';
import { createIndexService } from './services';
import { loadChirpsData } from './services/chirps';
import { AppController } from './state/controller';
import { HubTab, renderHubNav } from './ui/HubNav';
import { HubView } from './ui/HubView';

function mount(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app container is missing from index.html');

  const controller = new AppController(createIndexService());

  const setControllerIndex = (index: IndexKey): void => {
    const ctrl = controller as unknown as { setIndex?: (i: IndexKey) => void };
    if (typeof ctrl.setIndex === 'function') ctrl.setIndex(index);
  };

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

  // 4. Forecast View (2027–2035, all parameters)
  const forecastPanel = createForecastPanel({
    onSelectIndex: (index) => setControllerIndex(index as IndexKey),
  });
  forecastPanel.el.id = 'forecastView';
  forecastPanel.el.classList.add('view-hidden');

  const subscribable = controller as unknown as {
    subscribe?: (fn: (s: typeof controller.state) => void) => void;
  };
  if (typeof subscribable.subscribe === 'function') {
    subscribable.subscribe((state) => forecastPanel.update(state));
  }

  root.append(navHost, hubSection, dashboardShell, forecastPanel.el);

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
      if ('open' in reportBuilder && typeof reportBuilder.open === 'function') {
        reportBuilder.open();
      } else {
        controller.setReportOpen?.(true);
      }
      return;
    }

    hubSection.classList.toggle('view-hidden', tab !== 'hub');
    dashboardShell.classList.toggle(
      'view-hidden',
      tab === 'hub' || tab === 'forecast',
    );
    forecastPanel.el.classList.toggle('view-hidden', tab !== 'forecast');

    if (tab === 'hub') {
      document.body.setAttribute('data-param', 'hub');
      return;
    }

    if (tab === 'forecast') {
      document.body.setAttribute('data-param', 'forecast');
      forecastPanel.update(controller.state);
      return;
    }

    // Switch to NDVI / SAVI / LST / CHIRPS dashboard
    document.body.setAttribute('data-param', tab.toLowerCase());
    setControllerIndex(tab);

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
