// API shapes, mirrored from backend/app/schemas (spec §4.2). Datetimes are
// ISO strings in UTC; money is a JSON number (or a decimal string).

export type UUID = string;
export type ISODateTime = string;
export type ISODate = string;

export type Role = "admin" | "member";
export type StageKey = "new" | "contacted" | "qualified" | "won" | "lost";
export type StageLabelMode = "themed" | "plain";
export type LeadSource = "website" | "manual" | "import" | "referral" | "event" | "other";
export type ActivityKind = "note" | "call" | "email" | "meeting" | "whatsapp";
export type ActivityOutcome = "connected" | "no_answer" | "left_voicemail" | "replied" | "meeting_booked";
export type TaskKind = "call" | "email" | "meeting" | "todo";
export type TaskBucket = "overdue" | "today" | "week" | "later" | "none" | "done";
export type TagColor = "gold" | "amber" | "orange" | "ember" | "rose" | "sky" | "teal" | "stone";
export type Money = number | string | null;

export interface WorkspaceSettings {
  currency?: string;
  stale_days?: number;
  response_sla_hours?: number;
  lost_reasons?: string[];
  stage_label_mode?: StageLabelMode;
  members_can_export?: boolean;
}

export interface UserPrefs {
  theme?: "system" | "light" | "dark";
  shortcuts?: boolean;
  notifications?: boolean;
  /** Browser notifications for new bell items while a tab is open (opt-in). */
  browser_alerts?: boolean;
  [key: string]: unknown;
}

export interface WorkspaceBrief {
  id: UUID;
  name: string;
  is_demo: boolean;
  expires_at: ISODateTime | null;
  settings: WorkspaceSettings;
}

export interface Me {
  id: UUID;
  full_name: string;
  email: string;
  role: Role;
  timezone: string;
  must_change_password: boolean;
  prefs: UserPrefs;
  workspace: WorkspaceBrief;
}

export interface Workspace extends WorkspaceBrief {
  slug: string;
  public_form_key: string | null; // admins only
  created_at: ISODateTime | null;
}

export interface UserBrief {
  id: UUID;
  full_name: string;
}

export interface TagBrief {
  id: UUID;
  name: string;
  color: TagColor;
}

export interface TaskBrief {
  id: UUID;
  title: string;
  kind: TaskKind;
  due_at: ISODateTime | null;
  due_has_time: boolean;
}

export interface Lead {
  id: UUID;
  name: string;
  email: string;
  phone: string | null;
  company: string | null;
  company_size: string | null;
  message: string | null;
  source: LeadSource | null;
  status: StageKey;
  assigned_to_id: UUID | null;
  owner: UserBrief | null;
  value_amount: Money;
  currency: string | null;
  expected_close_date: ISODate | null;
  lost_reason: string | null;
  stage_changed_at: ISODateTime | null;
  last_activity_at: ISODateTime | null;
  first_response_at: ISODateTime | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  referrer: string | null;
  landing_path: string | null;
  archived_at: ISODateTime | null;
  created_by_id: UUID | null;
  created_at: ISODateTime | null;
  updated_at: ISODateTime | null;
  tags: TagBrief[];
  next_task: TaskBrief | null;
}

/** GET /api/leads/{id}. */
export interface LeadDetail extends Lead {
  created_by: UserBrief | null;
  open_tasks: TaskBrief[];
}

/** GET /api/leads/{id}/related. */
export interface RelatedLead {
  id: UUID;
  name: string;
  company: string | null;
  status: StageKey;
  reason: "duplicate" | "same_company" | "same_domain";
}

/** A row of GET /api/leads (same shape as Lead). */
export type LeadListItem = Lead;

export interface LeadCounts {
  mine: number;
  unassigned: number;
  open: number;
  waiting: number;
  stale: number;
  no_next_step: number;
  won_this_month: number;
  archived: number;
}

export interface LeadListResponse {
  items: LeadListItem[];
  total: number;
  page: number;
  page_size: number;
  counts: LeadCounts;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export type LeadView = "waiting" | "stale" | "no_next_step" | "won_this_month";
export type LeadSort =
  | "created_at" | "-created_at" | "value" | "-value"
  | "last_activity_at" | "-last_activity_at" | "next_due" | "name";

/** Query parameters of GET /api/leads (backend LeadFilters). All live in the URL. */
export interface LeadFilters {
  status?: StageKey[];
  owner?: string; // "me" | "none" | user id
  tag?: UUID[];
  source?: string;
  q?: string;
  value_min?: number;
  value_max?: number;
  created_from?: ISODate;
  created_to?: ISODate;
  close_before?: ISODate;
  stage_changed_from?: ISODate;
  stage_changed_to?: ISODate;
  stage_age_min?: number;
  stage_age_max?: number;
  lost_reason?: string;
  view?: LeadView;
  archived?: "0" | "1" | "only";
  sort?: LeadSort;
  page?: number;
}

export interface TaskLead {
  id: UUID;
  name: string;
  company: string | null;
  status: StageKey;
}

export interface Task {
  id: UUID;
  title: string;
  kind: TaskKind;
  due_at: ISODateTime | null;
  due_has_time: boolean;
  done_at: ISODateTime | null;
  bucket: TaskBucket;
  assignee: UserBrief | null;
  created_by_id: UUID;
  lead_id: UUID | null;
  lead: TaskLead | null;
  created_at: ISODateTime | null;
  updated_at: ISODateTime | null;
}

export type TimelineItem =
  | {
      type: "activity";
      at: ISODateTime;
      id: UUID;
      actor: UserBrief | null;
      kind: ActivityKind;
      outcome: ActivityOutcome | null;
      content: string;
      occurred_at: ISODateTime;
      created_at: ISODateTime;
      edited_at: ISODateTime | null;
    }
  | {
      type: "event";
      at: ISODateTime;
      id: UUID;
      actor: UserBrief | null;
      action: string;
      detail: string | null;
      meta: Record<string, unknown>;
    }
  | {
      type: "task_done";
      at: ISODateTime;
      id: UUID;
      actor: UserBrief | null;
      title: string;
      kind: TaskKind;
      due_at: ISODateTime | null;
      due_has_time: boolean;
    };

export interface TimelineResponse {
  items: TimelineItem[];
  next_before: ISODateTime | null;
}

/** GET /api/users: members see the first four fields, admins all of them. */
export interface TeamUser {
  id: UUID;
  full_name: string;
  role: Role;
  is_active: boolean;
  email?: string;
  last_login_at?: ISODateTime | null;
  open_leads?: number;
  overdue_tasks?: number;
}

export interface Notification {
  id: UUID;
  kind: string;
  body: string;
  lead_id: UUID | null;
  task_id: UUID | null;
  actor: UserBrief | null;
  created_at: ISODateTime;
  read_at: ISODateTime | null;
}

export interface NotificationList {
  items: Notification[];
  unread_count: number;
}

export interface Tag {
  id: UUID;
  name: string;
  color: TagColor;
  lead_count: number;
}

export interface SavedView {
  id: UUID;
  name: string;
  query: Partial<LeadFilters> & Record<string, unknown>;
  shared: boolean;
  position: number;
  owner_id: UUID;
  is_mine: boolean;
  can_edit: boolean;
  created_at: ISODateTime | null;
}

export interface TodayKpis {
  open_pipeline_value: Money;
  new_this_week: number;
  won_this_month_value: Money;
  overdue_tasks: number;
  currency: string;
}

export interface WaitingLead extends Lead {
  sla_due_at: ISODateTime | null;
}

export interface Today {
  kpis: TodayKpis;
  overdue: Task[];
  overdue_total: number;
  due_today: Task[];
  due_today_total: number;
  waiting: WaitingLead[];
  waiting_total: number;
  triage: Lead[];
  triage_total: number;
  going_cold: Lead[];
  going_cold_total: number;
  no_next_step: Lead[];
  no_next_step_total: number;
}

export interface PipelineColumn {
  status: StageKey;
  count: number;
  value_sum: Money;
  items: Lead[];
}

export interface AuthResult {
  user: Me;
}
