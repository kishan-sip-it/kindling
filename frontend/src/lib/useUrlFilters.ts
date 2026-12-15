// Lead filters live in the URL (spec §7.5), so every view is a shareable link
// and "every number is a door" drill-downs are plain links.
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { isStageKey } from "./stages";
import type { LeadFilters } from "./types";

const LIST_KEYS = ["status", "tag"] as const;
const NUMBER_KEYS = ["value_min", "value_max", "stage_age_min", "stage_age_max", "page"] as const;
const STRING_KEYS = [
  "owner", "source", "q", "created_from", "created_to", "close_before",
  "stage_changed_from", "stage_changed_to", "lost_reason", "view", "archived", "sort",
] as const;

/** Values the API uses when a filter is absent; they never appear in the URL. */
export const FILTER_DEFAULTS: Partial<Record<keyof LeadFilters, string | number>> = {
  sort: "-created_at",
  archived: "0",
  page: 1,
};

function isDefault(key: string, value: unknown): boolean {
  const fallback = FILTER_DEFAULTS[key as keyof LeadFilters];
  return fallback !== undefined && String(value) === String(fallback);
}

export function parseLeadFilters(params: URLSearchParams): LeadFilters {
  const out: Record<string, unknown> = {};
  const statuses = params.getAll("status").filter(isStageKey);
  if (statuses.length) out.status = statuses;
  const tags = params.getAll("tag").filter(Boolean);
  if (tags.length) out.tag = tags;
  for (const key of NUMBER_KEYS) {
    const raw = params.get(key);
    if (raw !== null && raw !== "" && Number.isFinite(Number(raw)) && !isDefault(key, raw)) out[key] = Number(raw);
  }
  for (const key of STRING_KEYS) {
    const raw = params.get(key);
    if (raw && !isDefault(key, raw)) out[key] = raw;
  }
  return out as LeadFilters;
}

export function leadFiltersToParams(filters: LeadFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "" || isDefault(key, value)) continue;
    if (Array.isArray(value)) value.forEach((v) => params.append(key, String(v)));
    else params.set(key, String(value));
  }
  return params;
}

/** [filters, update]: update merges, drops empty values and resets the page
 *  unless the page itself is being changed. */
export function useUrlFilters(): [LeadFilters, (next: Partial<LeadFilters>) => void] {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseLeadFilters(params), [params]);

  const update = useCallback(
    (next: Partial<LeadFilters>) => {
      setParams(
        (prev) => {
          const merged: Record<string, unknown> = { ...parseLeadFilters(prev), ...next };
          if (!("page" in next)) delete merged.page;
          for (const key of LIST_KEYS) {
            if (Array.isArray(merged[key]) && (merged[key] as unknown[]).length === 0) delete merged[key];
          }
          const out = leadFiltersToParams(merged as LeadFilters);
          // Keep unrelated params (e.g. ?lead= for the preview pane).
          prev.forEach((value, key) => {
            if (!(key in merged) && !out.has(key) && !(key in next) && key !== "page") out.append(key, value);
          });
          return out;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return [filters, update];
}
