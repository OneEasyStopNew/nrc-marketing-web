import { useEffect, useSyncExternalStore } from 'react';

/**
 * How many side drawers are open. Toasts sit bottom-right, which is where a
 * drawer keeps its footer buttons; while a drawer is open they move to the
 * bottom-left so they never cover them (14 Dec 2026).
 */
let open = 0;
const listeners = new Set<() => void>();
const notify = () => { listeners.forEach((l) => l()); };

/** Counts this drawer as open while `isOpen` is true. */
export function useMarkDrawerOpen(isOpen: boolean): void {
  useEffect(() => {
    if (!isOpen) return;
    open += 1;
    notify();
    return () => { open -= 1; notify(); };
  }, [isOpen]);
}

/** True while any side drawer is open. */
export function useAnyDrawerOpen(): boolean {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    () => open > 0,
    () => false,
  );
}
