/**
 * Keeps keyboard focus inside a dialog, and gives it back afterwards.
 *
 * Small enough to own rather than take a dependency for, and this app has two
 * overlays (welcome window, guided tour) that both need it.
 */

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function focusableWithin(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.offsetWidth > 0 || el.offsetHeight > 0 || el === document.activeElement,
  );
}

export interface FocusTrap {
  /** Remove the trap and return focus to whatever had it before. */
  release(): void;
  /** Focus the first control again, e.g. after the dialog's content changes. */
  focusFirst(): void;
}

/**
 * @param returnTo where to put focus on release. Defaults to whatever had
 * focus when the trap was created, which is wrong if the dialog was opened by
 * something that never took focus (a programmatic click, a keyboard shortcut),
 * so callers that know their trigger should pass it.
 */
export function trapFocus(container: HTMLElement, returnTo?: HTMLElement | null): FocusTrap {
  const previouslyFocused = returnTo ?? (document.activeElement as HTMLElement | null);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Tab') return;
    const items = focusableWithin(container);
    if (items.length === 0) {
      event.preventDefault();
      container.focus();
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;

    // Wrap around at both ends, and pull focus back if it escaped entirely.
    if (event.shiftKey && (active === first || !container.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !container.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  document.addEventListener('keydown', onKeyDown, true);

  const focusFirst = () => {
    const items = focusableWithin(container);
    (items[0] ?? container).focus();
  };
  focusFirst();

  return {
    focusFirst,
    release() {
      document.removeEventListener('keydown', onKeyDown, true);
      // Returning focus to the trigger is what makes the dialog usable by keyboard.
      if (previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus();
      }
    },
  };
}
