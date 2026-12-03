/**
 * Minimal observable store. No framework: a frozen state object, a setter that
 * shallow-merges, and subscribers notified once per change.
 *
 * Every view reads from this one store, so changing the index, year, compare
 * mode or selected zone updates the map, legend, info card, figures and tables
 * from a single source of truth.
 */

export type Listener<T> = (state: T, previous: T) => void;
export type Unsubscribe = () => void;

export interface Store<T extends object> {
  getState(): T;
  setState(patch: Partial<T> | ((state: T) => Partial<T>)): void;
  subscribe(listener: Listener<T>): Unsubscribe;
  /** Fire a listener only when the selected slice changes (Object.is). */
  watch<S>(select: (state: T) => S, listener: (value: S, previous: S) => void): Unsubscribe;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<Listener<T>>();

  function setState(patch: Partial<T> | ((state: T) => Partial<T>)): void {
    const resolved = typeof patch === 'function' ? patch(state) : patch;
    let changed = false;
    for (const key of Object.keys(resolved) as Array<keyof T>) {
      if (!Object.is(state[key], resolved[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;

    const previous = state;
    state = { ...state, ...resolved };
    for (const listener of [...listeners]) listener(state, previous);
  }

  return {
    getState: () => state,
    setState,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    watch(select, listener) {
      let current = select(state);
      return this.subscribe((next) => {
        const value = select(next);
        if (!Object.is(value, current)) {
          const previous = current;
          current = value;
          listener(value, previous);
        }
      });
    },
  };
}
