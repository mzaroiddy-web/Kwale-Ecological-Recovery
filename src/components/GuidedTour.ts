/**
 * Guided tour: dims the page, cuts a hole around one element at a time and
 * anchors a callout to it.
 *
 * Two deliberate properties:
 *  - the tour never changes what the app is showing. A transparent blocker
 *    swallows clicks, and the selected index, year, tab, compare mode and zone
 *    are captured on start and restored on end.
 *  - a step whose anchor is missing or invisible is skipped rather than
 *    pointing at nothing; the data-quality flag only exists in a flagged year.
 */

import { TOUR_LABELS, TOUR_STEPS, type TourStep } from '../content/onboarding';
import { hasArea, placeCallout, type Box } from '../ui/position';
import { trapFocus, type FocusTrap } from '../ui/focusTrap';
import { el } from '../ui/dom';

export interface TourSnapshot {
  index: string;
  year: number;
  tab: string;
  compare: boolean;
  selectedZoneId: string | null;
}

export interface GuidedTourOptions {
  /** Read the app state the tour promises not to disturb. */
  snapshot: () => TourSnapshot;
  /** Put the app back the way it was. */
  restore: (snapshot: TourSnapshot) => void;
  onEnd?: () => void;
  steps?: TourStep[];
}

export interface GuidedTour {
  element: HTMLElement;
  start(): void;
  end(): void;
  readonly isRunning: boolean;
}

function boxOf(element: Element): Box {
  const rect = element.getBoundingClientRect();
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
}

function prefersReducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function createGuidedTour(options: GuidedTourOptions): GuidedTour {
  const steps = options.steps ?? TOUR_STEPS;

  let running = false;
  let order: TourStep[] = [];
  let current = 0;
  let snapshot: TourSnapshot | null = null;
  let trap: FocusTrap | null = null;

  // Swallows every click so the tour cannot alter the app's state.
  const blocker = el('div', { class: 'tour-blocker' });
  // Dims everything except the anchor, via a very large outward box-shadow.
  const cutout = el('div', { class: 'tour-cutout' });

  const stepCounter = el('span', { class: 'tour-step num' });
  const title = el('h2', { class: 'tour-title', id: 'tour-title' });
  const bodyText = el('p', { class: 'tour-body' });

  const backButton = el('button', { type: 'button', text: TOUR_LABELS.back });
  const nextButton = el('button', { type: 'button', class: 'is-active', text: TOUR_LABELS.next });
  const endButton = el('button', { type: 'button', class: 'tour-end', text: TOUR_LABELS.end });

  const callout = el(
    'div',
    {
      class: 'tour-callout',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'tour-title',
      tabindex: '-1',
    },
    [
      el('div', { class: 'tour-head' }, [stepCounter, endButton]),
      title,
      bodyText,
      el('div', { class: 'tour-actions' }, [backButton, nextButton]),
    ],
  );

  const root = el('div', { class: 'tour-root' }, [blocker, cutout, callout]);
  root.hidden = true;

  // ---- step selection ----------------------------------------------------

  /** Anchors that exist and have a size, in the authored order. */
  function resolveSteps(): TourStep[] {
    return steps.filter((step) => {
      const node = document.querySelector(step.anchor);
      if (!node) return false;
      return hasArea(boxOf(node)) || !step.optional;
    });
  }

  function anchorFor(step: TourStep): HTMLElement | null {
    return document.querySelector<HTMLElement>(step.anchor);
  }

  // ---- positioning -------------------------------------------------------

  function position(): void {
    const step = order[current];
    if (!step) return;
    const anchor = anchorFor(step);
    if (!anchor) return;

    const box = boxOf(anchor);
    const viewport = { width: window.innerWidth, height: window.innerHeight };

    const padding = 6;
    cutout.style.top = `${box.top - padding}px`;
    cutout.style.left = `${box.left - padding}px`;
    cutout.style.width = `${box.width + padding * 2}px`;
    cutout.style.height = `${box.height + padding * 2}px`;

    const size = { width: callout.offsetWidth, height: callout.offsetHeight };
    const placed = placeCallout(box, size, viewport, { gap: 14, margin: 12 });
    callout.style.top = `${placed.top}px`;
    callout.style.left = `${placed.left}px`;
    callout.dataset.placement = placed.placement;
  }

  function showStep(): void {
    const step = order[current];
    if (!step) {
      end();
      return;
    }

    stepCounter.textContent = TOUR_LABELS.stepLabel(current + 1, order.length);
    title.textContent = step.title;
    bodyText.textContent = step.body;
    backButton.disabled = current === 0;
    nextButton.textContent = current === order.length - 1 ? TOUR_LABELS.done : TOUR_LABELS.next;

    const anchor = anchorFor(step);
    if (anchor) {
      // Bring the anchor into view before measuring, or the callout is placed
      // against a rectangle that is about to move.
      anchor.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }

    position();
    // Re-measure after any smooth scrolling and layout have settled.
    requestAnimationFrame(position);
    window.setTimeout(position, prefersReducedMotion() ? 0 : 320);

    nextButton.focus();
  }

  // ---- lifecycle ---------------------------------------------------------

  function start(): void {
    if (running) return;
    order = resolveSteps();
    if (order.length === 0) return;

    running = true;
    current = 0;
    snapshot = options.snapshot();
    root.hidden = false;

    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);

    showStep();
    trap = trapFocus(callout);
  }

  function end(): void {
    if (!running) return;
    running = false;
    root.hidden = true;

    window.removeEventListener('resize', position);
    window.removeEventListener('scroll', position, true);

    trap?.release();
    trap = null;

    // The tour is read-only, but restore anyway: a step may have scrolled the
    // page or a future step may interact with the app.
    if (snapshot) options.restore(snapshot);
    snapshot = null;

    options.onEnd?.();
  }

  // ---- events ------------------------------------------------------------

  backButton.addEventListener('click', () => {
    if (current > 0) {
      current -= 1;
      showStep();
    }
  });

  nextButton.addEventListener('click', () => {
    if (current < order.length - 1) {
      current += 1;
      showStep();
    } else {
      end();
    }
  });

  endButton.addEventListener('click', end);
  blocker.addEventListener('click', end);

  callout.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      end();
    } else if (event.key === 'ArrowRight') {
      nextButton.click();
    } else if (event.key === 'ArrowLeft') {
      backButton.click();
    }
  });

  return {
    element: root,
    start,
    end,
    get isRunning() {
      return running;
    },
  };
}
