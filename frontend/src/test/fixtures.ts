// Builders for API objects in tests. Every builder fills a complete, valid
// object; tests override only what they assert on.
import type { Lead, LeadCounts, LeadListResponse, Task, TeamUser, Today } from "../lib/types";

let seq = 0;
const uuid = (n: number) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const ASHA = { id: "11111111-1111-4111-8111-111111111111", full_name: "Asha Rao" };
export const RIYA = { id: "22222222-2222-4222-8222-222222222222", full_name: "Riya Sharma" };

export function makeLead(overrides: Partial<Lead> = {}): Lead {
  seq += 1;
  return {
    id: uuid(seq),
    name: `Lead ${seq}`,
    email: `lead${seq}@example.com`,
    phone: null,
    company: null,
    company_size: null,
    message: null,
    source: "website",
    status: "new",
    assigned_to_id: null,
    owner: null,
    value_amount: null,
    currency: "INR",
    expected_close_date: null,
    lost_reason: null,
    stage_changed_at: null,
    last_activity_at: null,
    first_response_at: null,
    utm_source: null,
    utm_medium: null,
    utm_campaign: null,
    referrer: null,
    landing_path: null,
    archived_at: null,
    created_by_id: null,
    created_at: "2026-03-10T08:00:00Z",
    updated_at: "2026-03-10T08:00:00Z",
    tags: [],
    next_task: null,
    ...overrides,
  };
}

export function makeTask(overrides: Partial<Task> = {}): Task {
  seq += 1;
  return {
    id: uuid(1000 + seq),
    title: `Task ${seq}`,
    kind: "call",
    due_at: "2026-03-10T18:29:59Z",
    due_has_time: false,
    done_at: null,
    bucket: "today",
    assignee: ASHA,
    created_by_id: ASHA.id,
    lead_id: null,
    lead: null,
    created_at: "2026-03-09T08:00:00Z",
    updated_at: "2026-03-09T08:00:00Z",
    ...overrides,
  };
}

export const ZERO_COUNTS: LeadCounts = {
  mine: 0, unassigned: 0, open: 0, waiting: 0, stale: 0, no_next_step: 0, won_this_month: 0, archived: 0,
};

export function makeLeadList(items: Lead[], overrides: Partial<LeadListResponse> = {}): LeadListResponse {
  return { items, total: items.length, page: 1, page_size: 50, counts: ZERO_COUNTS, ...overrides };
}

export function makeToday(overrides: Partial<Today> = {}): Today {
  return {
    kpis: { open_pipeline_value: 0, new_this_week: 0, won_this_month_value: 0, overdue_tasks: 0, currency: "INR" },
    overdue: [], overdue_total: 0,
    due_today: [], due_today_total: 0,
    waiting: [], waiting_total: 0,
    triage: [], triage_total: 0,
    going_cold: [], going_cold_total: 0,
    no_next_step: [], no_next_step_total: 0,
    ...overrides,
  };
}

export const TEAM: TeamUser[] = [
  { ...ASHA, role: "admin", is_active: true },
  { ...RIYA, role: "member", is_active: true },
];

/** Makes useMediaQuery see a viewport `width` px wide; returns a restore function. */
export function setViewport(width: number): () => void {
  const original = window.matchMedia;
  const matches = (query: string) =>
    query
      .split(/\s+and\s+/)
      .every((part) => {
        const min = /min-width:\s*(\d+)px/.exec(part);
        const max = /max-width:\s*(\d+)px/.exec(part);
        if (min) return width >= Number(min[1]);
        if (max) return width <= Number(max[1]);
        return false;
      });
  window.matchMedia = ((query: string) => ({
    matches: matches(query),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}
