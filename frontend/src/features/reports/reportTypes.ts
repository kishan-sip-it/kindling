// Response shapes of GET /api/reports/* (backend services/report_service.py).
// Money is a decimal string; every row carries `filter`, a Leads list query.
import type { StageKey } from "../../lib/types";

export type ReportName = "summary" | "funnel" | "sources" | "reps" | "won-by-month" | "aging" | "lost-reasons";

export interface Summary {
  open_pipeline_value: string;
  won_value: string;
  win_rate: number | null;
  median_first_response_minutes: number | null;
  within_sla_pct: number | null;
  won: number;
  lost: number;
  currency: string;
  filters: Record<"open_pipeline_value" | "won_value" | "win_rate" | "median_first_response_minutes" | "within_sla_pct", string>;
}

export interface FunnelRow {
  status: StageKey;
  count: number;
  value: string;
  dropped: number | null;
  filter: string;
}

export interface SourceRow {
  source: string | null;
  leads: number;
  won: number;
  lost: number;
  win_rate: number | null;
  won_value: string;
  median_response_minutes: number | null;
  filter: string;
}

export interface RepRow {
  user_id: string;
  full_name: string;
  is_active: boolean;
  is_me: boolean;
  open: number;
  open_value: string;
  won: number;
  won_value: string;
  overdue_tasks: number;
  median_response_minutes: number | null;
  filter: string;
}

export interface MonthRow {
  month: string;
  count: number;
  value: string;
  filter: string;
}

export interface AgingCell {
  bucket: string;
  min_days: number;
  max_days: number | null;
  count: number;
  value: string;
  filter: string;
}

export interface AgingRow {
  status: StageKey;
  count: number;
  value: string;
  filter: string;
  cells: AgingCell[];
}

export interface LostReasonRow {
  reason: string | null;
  count: number;
  value: string;
  filter: string;
}
