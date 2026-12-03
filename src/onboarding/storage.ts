/**
 * Remembers that the welcome window has been seen.
 *
 * localStorage throws in a private window, with site data blocked, and in some
 * embedded webviews, so every access is guarded. When storage is unavailable
 * the flag falls back to module scope: the window then shows once per page
 * load rather than on every interaction, which is the sane degradation.
 */

import { STORAGE_KEY } from '../content/onboarding';

const SEEN_VALUE = 'seen';

/** Set when storage is unusable, so the window is not shown twice in one load. */
let sessionFallback = false;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function hasSeenOnboarding(storage: StorageLike | null = defaultStorage()): boolean {
  if (sessionFallback) return true;
  if (!storage) return false;
  try {
    return storage.getItem(STORAGE_KEY) === SEEN_VALUE;
  } catch {
    return false;
  }
}

export function markOnboardingSeen(storage: StorageLike | null = defaultStorage()): void {
  sessionFallback = true;
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, SEEN_VALUE);
  } catch {
    // Storage is full or blocked: the in-memory flag already covers this load.
  }
}

/** Used by tests, and handy from the console when checking the first-run path. */
export function resetOnboarding(storage: StorageLike | null = defaultStorage()): void {
  sessionFallback = false;
  if (!storage) return;
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do; the caller only asked to forget.
  }
}
