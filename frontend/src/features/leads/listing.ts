// Leads list plumbing: fetching, the built-in quick views, filter comparison
// and the export link. Every filter lives in the URL (spec §7.5).
import { api, type QueryParams } from "../../lib/api";
import type { LeadCounts, LeadFilters, LeadListResponse, SavedView } from "../../lib/types";
import { leadFiltersToParams, parseLeadFilters } from "../../lib/useUrlFilters";

export const PAGE_SIZE = 50;

export function filtersToQuery(filters: LeadFilters): QueryParams {
  const out: QueryParams = {};
  for (const [key, value] of leadFiltersToParams({ ...filters, page: undefined })) out[key] = value;
  // URLSearchParams entries collapse repeated keys; rebuild the lists.
  if (filters.status?.length) out.status = filters.status;
  if (filters.tag?.length) out.tag = filters.tag;
  return out;
}

export function fetchLeads(filters: LeadFilters, page = filters.page ?? 1): Promise<LeadListResponse> {
  return api.get<LeadListResponse>("/api/leads", { ...filtersToQuery(filters), page, page_size: PAGE_SIZE });
}

/** GET /api/leads/export.csv with the same filters (the browser downloads it). */
export function exportHref(filters: LeadFilters): string {
  const qs = leadFiltersToParams({ ...filters, page: undefined }).toString();
  return qs ? `/api/leads/export.csv?${qs}` : "/api/leads/export.csv";
}

/** The filters that define what a view shows (page is navigation, not a filter). */
export function viewFilters(filters: LeadFilters): LeadFilters {
  return { ...filters, page: undefined };
}

export function sameFilters(a: LeadFilters, b: LeadFilters): boolean {
  const norm = (f: LeadFilters) => [...leadFiltersToParams(viewFilters(f))].map(([k, v]) => `${k}=${v}`).sort().join("&");
  return norm(a) === norm(b);
}

/** Only the filter keys the API knows (saved views may carry extra keys). */
export function savedViewFilters(view: SavedView): LeadFilters {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(view.query ?? {})) {
    if (Array.isArray(value)) value.forEach((v) => params.append(key, String(v)));
    else if (value !== null && value !== undefined) params.set(key, String(value));
  }
  return viewFilters(parseLeadFilters(params));
}

export interface QuickView {
  value: string;
  label: string;
  filters: LeadFilters;
  count?: keyof LeadCounts;
  adminOnly?: boolean;
}

/** Built-in tabs. Each count equals the total of the list behind it. */
export const QUICK_VIEWS: QuickView[] = [
  { value: "all", label: "All", filters: {} },
  { value: "mine", label: "Mine", filters: { owner: "me" }, count: "mine" },
  { value: "unassigned", label: "Unassigned", filters: { owner: "none" }, count: "unassigned" },
  { value: "waiting", label: "Waiting", filters: { view: "waiting" }, count: "waiting" },
  { value: "stale", label: "Going cold", filters: { view: "stale" }, count: "stale" },
  { value: "no_next_step", label: "No next step", filters: { view: "no_next_step" }, count: "no_next_step" },
  { value: "won_this_month", label: "Won this month", filters: { view: "won_this_month" }, count: "won_this_month" },
  { value: "archived", label: "Archived", filters: { archived: "only" }, count: "archived", adminOnly: true },
];

export const SAVED_PREFIX = "sv:";

/** Which tab the current URL belongs to: the saved view in ?sv=, else the quick view whose filter is set. */
export function activeTab(filters: LeadFilters, savedId: string | null, saved: SavedView[]): { value: string; filters: LeadFilters } {
  const view = savedId ? saved.find((v) => v.id === savedId) : undefined;
  if (view) return { value: SAVED_PREFIX + view.id, filters: savedViewFilters(view) };
  const pick = (value: string) => QUICK_VIEWS.find((q) => q.value === value) as QuickView;
  let quick = pick("all");
  if (filters.view) quick = pick(filters.view);
  else if (filters.archived === "only") quick = pick("archived");
  else if (filters.owner === "me") quick = pick("mine");
  else if (filters.owner === "none") quick = pick("unassigned");
  return { value: quick.value, filters: quick.filters };
}

/** True when any filter is set (sort and page excluded). */
export function hasFilters(filters: LeadFilters): boolean {
  return Object.values(viewFilters({ ...filters, sort: undefined })).some(
    (v) => v !== undefined && !(Array.isArray(v) && v.length === 0),
  );
}
