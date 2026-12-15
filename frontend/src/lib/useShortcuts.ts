// Keyboard shortcuts (spec §7.0). Keys: "c", "?", "/", sequences "g t", and
// "mod+k" (⌘ on macOS, Ctrl elsewhere). Single-key shortcuts never fire while
// typing in a field (WCAG 2.1.4), with Shift held (except "?"), or while a
// dialog, sheet or popover is open; all of them stop when `enabled` is false.
import { useEffect, useRef } from "react";

export type ShortcutMap = Record<string, () => void>;

const SEQUENCE_MS = 1000;

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.getAttribute("contenteditable") === "true" || target.getAttribute("contenteditable") === "") return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type;
    return !["checkbox", "radio", "button", "submit", "reset", "range", "color"].includes(type);
  }
  return false;
}

const OPEN_LAYER = '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], dialog[open]';

/** True while a Radix dialog / sheet / popover (or a native <dialog>) is open. */
export function isLayerOpen(): boolean {
  return document.querySelector(OPEN_LAYER) !== null;
}

export function useShortcuts(map: ShortcutMap, opts: { enabled?: boolean } = {}): void {
  const enabled = opts.enabled ?? true;
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    if (!enabled) return;
    let pending: string | null = null;
    let pendingAt = 0;

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      const shortcuts = mapRef.current;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      const mod = event.metaKey || event.ctrlKey;

      if (mod) {
        if (event.altKey || event.shiftKey) return;
        const handler = shortcuts[`mod+${key}`];
        if (handler) {
          event.preventDefault();
          handler();
        }
        return;
      }
      if (event.altKey || isTypingTarget(event.target)) return;
      const typed = event.key === "?" ? "?" : key;
      // "C" is not "c"; "?" needs Shift on most layouts.
      if (event.shiftKey && typed !== "?") return;
      if (isLayerOpen()) {
        pending = null;
        return;
      }
      if (pending && Date.now() - pendingAt < SEQUENCE_MS) {
        const handler = shortcuts[`${pending} ${typed}`];
        pending = null;
        if (handler) {
          event.preventDefault();
          handler();
          return;
        }
      }
      pending = null;
      const startsSequence = Object.keys(shortcuts).some((k) => k.startsWith(`${typed} `));
      if (startsSequence) {
        pending = typed;
        pendingAt = Date.now();
        return;
      }
      const handler = shortcuts[typed];
      if (handler) {
        event.preventDefault();
        handler();
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
