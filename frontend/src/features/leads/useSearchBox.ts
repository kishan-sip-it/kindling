// The Leads search box: typing is instant, the URL (and so the query) follows
// 300 ms after the last keystroke. Clearing filters elsewhere empties the box.
import { useEffect, useRef, useState } from "react";
import { useUrlFilters } from "../../lib/useUrlFilters";

export const SEARCH_DEBOUNCE_MS = 300;

export function useSearchBox(delay = SEARCH_DEBOUNCE_MS): [string, (value: string) => void] {
  const [filters, update] = useUrlFilters();
  const urlQ = filters.q ?? "";
  const [value, setValue] = useState(urlQ);
  // The last q this box wrote to (or read from) the URL.
  const synced = useRef(urlQ);

  useEffect(() => {
    if (urlQ !== synced.current) {
      synced.current = urlQ;
      setValue(urlQ);
    }
  }, [urlQ]);

  useEffect(() => {
    const next = value.trim();
    if (next === synced.current) return;
    const id = window.setTimeout(() => {
      synced.current = next;
      update({ q: next || undefined });
    }, delay);
    return () => window.clearTimeout(id);
  }, [value, delay, update]);

  return [value, setValue];
}
