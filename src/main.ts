/**
 * Application entry point: build the shell, wire it to one controller, load.
 */

import 'maplibre-gl/dist/maplibre-gl.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/components.css';
import './styles/leaflet.css';
import './styles/onboarding.css';
import './styles/report.css';

import { AnalysisPanel } from './components/AnalysisPanel';
import { ControlRail } from './components/ControlRail';
import { Header } from './components/Header';
import { MapRegion } from './components/MapRegion';
import { MethodsDrawer } from './components/MethodsDrawer';
import { createOnboarding } from './components/Onboarding';
import { createReportBuilder } from './components/ReportBuilder';
import { createIndexService } from './services';
import { AppController } from './state/controller';

function mount(): void {
  const root = document.getElementById('app');
  if (!root) throw new Error('#app container is missing from index.html');

  const controller = new AppController(createIndexService());

  root.append(
    Header(controller),
    ControlRail(controller),
    MapRegion(controller),
    AnalysisPanel(controller),
  );

  // Overlays are siblings of the app shell, not children of it. Printing
  // hides .app, and anything inside it goes with it: with the report overlay
  // nested there, "Print" produced a blank page.
  document.body.append(
    ...MethodsDrawer(controller),
    ...createOnboarding(controller).elements,
    createReportBuilder(controller).element,
  );

  // Escape closes the drawer and the info card from anywhere.
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (controller.state.methodsOpen) controller.setMethodsOpen(false);
    else if (controller.state.infoCardOpen) controller.closeInfoCard();
  });

  void controller.init();

}

mount();
