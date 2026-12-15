// The phone "+" button (TabBar) hides while a screen needs the bottom edge,
// e.g. the Leads bulk bar in Select mode. A counter, so two callers can't
// show it again early.
import { useEffect, useSyncExternalStore } from "react";

let hiders = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Hides the floating "+" while `active` is true. */
export function useHideFab(active: boolean) {
  useEffect(() => {
    if (!active) return;
    hiders += 1;
    emit();
    return () => {
      hiders -= 1;
      emit();
    };
  }, [active]);
}

export function useFabHidden(): boolean {
  return useSyncExternalStore(subscribe, () => hiders > 0);
}
