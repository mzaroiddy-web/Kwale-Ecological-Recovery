import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hasSeenOnboarding, markOnboardingSeen, resetOnboarding } from '../storage';
import { STORAGE_KEY } from '../../content/onboarding';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

const throwingStorage = {
  getItem: () => {
    throw new DOMException('denied');
  },
  setItem: () => {
    throw new DOMException('quota');
  },
  removeItem: () => {
    throw new DOMException('denied');
  },
};

beforeEach(() => {
  resetOnboarding(memoryStorage());
});

describe('onboarding storage', () => {
  it('reports unseen on a first visit', () => {
    expect(hasSeenOnboarding(memoryStorage())).toBe(false);
  });

  it('remembers that it has been seen', () => {
    const storage = memoryStorage();
    markOnboardingSeen(storage);
    expect(storage.data.get(STORAGE_KEY)).toBe('seen');
    expect(hasSeenOnboarding(storage)).toBe(true);
  });

  it('keys on the versioned key, so bumping the version shows it again', () => {
    const storage = memoryStorage({ 'kwale.onboarding.v0': 'seen' });
    expect(hasSeenOnboarding(storage)).toBe(false);
  });

  it('ignores an unrelated value under the key', () => {
    expect(hasSeenOnboarding(memoryStorage({ [STORAGE_KEY]: 'nope' }))).toBe(false);
  });

  it('forgets again on reset', () => {
    const storage = memoryStorage();
    markOnboardingSeen(storage);
    resetOnboarding(storage);
    expect(hasSeenOnboarding(storage)).toBe(false);
  });

  it('survives storage that throws on read', () => {
    expect(() => hasSeenOnboarding(throwingStorage)).not.toThrow();
    expect(hasSeenOnboarding(throwingStorage)).toBe(false);
  });

  it('survives storage that throws on write, and then suppresses for this load', () => {
    expect(() => markOnboardingSeen(throwingStorage)).not.toThrow();
    // The in-memory fallback stops it reappearing in the same page load.
    expect(hasSeenOnboarding(throwingStorage)).toBe(true);
  });

  it('treats missing storage as a first visit without throwing', () => {
    expect(hasSeenOnboarding(null)).toBe(false);
    expect(() => markOnboardingSeen(null)).not.toThrow();
    expect(hasSeenOnboarding(null)).toBe(true);
  });

  it('does not read storage once the session fallback is set', () => {
    const storage = memoryStorage();
    const spy = vi.spyOn(storage, 'getItem');
    markOnboardingSeen(null); // sets the fallback
    expect(hasSeenOnboarding(storage)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
  });
});
