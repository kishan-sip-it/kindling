// Every TanStack Query key in one place. Prefix keys (no argument) match all
// variants, e.g. qk.leads() invalidates every filtered list.
import type { LeadFilters } from "./types";

type Params = Record<string, unknown>;

export const qk = {
  me: () => ["me"] as const,
  leads: (f?: LeadFilters) => (f ? (["leads", f] as const) : (["leads"] as const)),
  lead: (id?: string) => (id ? (["lead", id] as const) : (["lead"] as const)),
  timeline: (id?: string) => (id ? (["timeline", id] as const) : (["timeline"] as const)),
  today: (scope?: "me" | "team") => (scope ? (["today", scope] as const) : (["today"] as const)),
  pipeline: (f?: LeadFilters) => (f ? (["pipeline", f] as const) : (["pipeline"] as const)),
  tasks: (p?: Params) => (p ? (["tasks", p] as const) : (["tasks"] as const)),
  users: () => ["users"] as const,
  notifications: () => ["notifications"] as const,
  report: (name?: string, p?: Params) =>
    name ? (p ? (["report", name, p] as const) : (["report", name] as const)) : (["report"] as const),
  views: () => ["views"] as const,
  tags: () => ["tags"] as const,
  workspace: () => ["workspace"] as const,
};
