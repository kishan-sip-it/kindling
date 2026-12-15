// Every lead change the UI makes (spec §8): optimistic patches on the lists,
// the board, the lead detail and Today; rollback on error; Undo for 8 s on
// stage moves, assignment, archive and bulk (spec §7.0). Board, lead detail,
// tasks and the command palette reuse these hooks.
import { useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { formatMoney } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import { stageLabel } from "../../lib/stages";
import type {
  ActivityKind,
  ActivityOutcome,
  Lead,
  LeadDetail,
  LeadListResponse,
  Paged,
  PipelineColumn,
  StageKey,
  TagBrief,
  Task,
  TaskKind,
  TeamUser,
  TimelineItem,
  TimelineResponse,
  Today,
  UserBrief,
} from "../../lib/types";
import { useMe } from "../../lib/useMe";
import { UNDO_MS, useOptimistic, type CachePatch } from "../../lib/useOptimistic";
import { toast } from "sonner";

type LeadUpdate = (lead: Lead) => Lead;

// ---------------------------------------------------------------- cache helpers

function isInfinite(value: unknown): value is InfiniteData<LeadListResponse> {
  return !!value && typeof value === "object" && Array.isArray((value as InfiniteData<unknown>).pages);
}

function patchList(list: LeadListResponse, ids: Set<string>, update: LeadUpdate, remove: boolean): LeadListResponse {
  if (!list.items.some((l) => ids.has(l.id))) return list;
  const items = remove ? list.items.filter((l) => !ids.has(l.id)) : list.items.map((l) => (ids.has(l.id) ? update(l) : l));
  return { ...list, items, total: list.total - (list.items.length - items.length) };
}

/** Updates (or removes) the leads `ids` in a cached lead list (paged or "Load more"). */
export function patchLeadListCache(old: unknown, ids: Set<string>, update: LeadUpdate, remove = false): unknown {
  if (!old) return old;
  if (isInfinite(old)) return { ...old, pages: old.pages.map((p) => patchList(p, ids, update, remove)) };
  return patchList(old as LeadListResponse, ids, update, remove);
}

const amount = (lead: Lead) => {
  const n = Number(lead.value_amount ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Updates the leads `ids` on the board; a lead whose stage changed moves to the top of its new column. */
export function patchPipelineCache(old: unknown, ids: Set<string>, update: LeadUpdate, remove = false): unknown {
  if (!Array.isArray(old)) return old;
  const columns = old as PipelineColumn[];
  const moved: Lead[] = [];
  const next = columns.map((col) => {
    if (!col.items.some((l) => ids.has(l.id))) return col;
    let count = col.count;
    let sum = Number(col.value_sum ?? 0);
    const items: Lead[] = [];
    for (const lead of col.items) {
      if (!ids.has(lead.id)) {
        items.push(lead);
        continue;
      }
      const after = update(lead);
      if (remove || after.status !== col.status) {
        count -= 1;
        sum -= amount(lead);
        if (!remove) moved.push(after);
      } else {
        sum += amount(after) - amount(lead);
        items.push(after);
      }
    }
    return { ...col, items, count, value_sum: sum };
  });
  if (!moved.length) return next;
  return next.map((col) => {
    const arriving = moved.filter((l) => l.status === col.status);
    if (!arriving.length) return col;
    return {
      ...col,
      items: [...arriving, ...col.items],
      count: col.count + arriving.length,
      value_sum: Number(col.value_sum ?? 0) + arriving.reduce((s, l) => s + amount(l), 0),
    };
  });
}

const TODAY_LEAD_LISTS = ["waiting", "triage", "going_cold", "no_next_step"] as const;

/** Updates the leads `ids` on Today. Triage only holds new unassigned leads, so a claimed lead leaves it at once. */
export function patchTodayCache(old: unknown, ids: Set<string>, update: LeadUpdate, remove = false): unknown {
  if (!old || typeof old !== "object") return old;
  const today = { ...(old as Today) };
  for (const name of TODAY_LEAD_LISTS) {
    const list = today[name] as Lead[];
    if (!list.some((l) => ids.has(l.id))) continue;
    const kept: Lead[] = [];
    for (const lead of list) {
      if (!ids.has(lead.id)) {
        kept.push(lead);
        continue;
      }
      const after = update(lead);
      const stays = !remove && (name !== "triage" || (after.status === "new" && !after.assigned_to_id));
      if (stays) kept.push(after);
    }
    (today as unknown as Record<string, unknown>)[name] = kept;
    const totalKey = `${name}_total` as const;
    (today as unknown as Record<string, number>)[totalKey] = Math.max(0, today[totalKey] - (list.length - kept.length));
  }
  return today;
}

/** Patches for every cache that shows these leads: lists, board, Today and each lead's detail. */
export function leadPatches(ids: string[], update: LeadUpdate, opts: { remove?: boolean } = {}): CachePatch[] {
  const set = new Set(ids);
  const remove = !!opts.remove;
  return [
    { key: qk.leads(), update: (old) => patchLeadListCache(old, set, update, remove) },
    { key: qk.pipeline(), update: (old) => patchPipelineCache(old, set, update, remove) },
    { key: qk.today(), update: (old) => patchTodayCache(old, set, update, remove) },
    ...ids.map((id) => ({ key: qk.lead(id), update: (old: unknown) => (old ? update(old as LeadDetail) : old) })),
  ];
}

/** "Refetch when settled" without changing anything first (creates, logs). */
export function touch(...keys: CachePatch["key"][]): CachePatch[] {
  return keys.map((key) => ({ key, update: (old: unknown) => old }));
}

function ownerFromUsers(client: QueryClient, id: string | null): UserBrief | null {
  if (!id) return null;
  const users = client.getQueryData<TeamUser[]>(qk.users()) ?? [];
  const user = users.find((u) => u.id === id);
  return user ? { id: user.id, full_name: user.full_name } : { id, full_name: "" };
}

function useWorkspaceDisplay() {
  const { data: me } = useMe();
  return {
    currency: me?.workspace.settings.currency ?? "INR",
    mode: me?.workspace.settings.stage_label_mode ?? "themed",
    me,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---------------------------------------------------------------- single lead

export interface StageVars {
  /** The lead as it is now (Undo puts this stage back). */
  lead: Lead;
  status: StageKey;
  lost_reason?: string | null;
}

export function stageMessage(lead: Lead, status: StageKey, mode: "themed" | "plain", currency: string): string {
  if (status === "won") return lead.value_amount != null ? `Won · ${formatMoney(lead.value_amount, currency)}` : "Won";
  return `${lead.name} moved to ${stageLabel(status, mode)}`;
}

/** After Won or Lost: "Close 2 open tasks?" (spec §7.6). Completes every open
 *  task on the lead the caller may complete; the rest stay open. */
function offerToCloseTasks(client: QueryClient, lead: Lead, count: number) {
  toast(`Close ${plural(count, "open task")}?`, {
    duration: UNDO_MS,
    action: {
      label: "Close them",
      onClick: async () => {
        try {
          const list = await api.get<Paged<Task>>("/api/tasks", { owner: "all", lead_id: lead.id });
          const open = list.items.filter((t) => !t.done_at);
          const results = await Promise.allSettled(open.map((t) => api.post(`/api/tasks/${t.id}/complete`, {})));
          const done = results.filter((r) => r.status === "fulfilled").length;
          if (done < open.length) toast.error(`Closed ${done} of ${open.length}. Only the task's owner or an admin can close the rest.`);
          else toast(`Closed ${plural(done, "task")}`);
        } catch {
          toast.error("Couldn't close the tasks. Check your connection and try again.");
        }
        for (const key of [qk.tasks(), qk.today(), qk.lead(lead.id), qk.timeline(lead.id), qk.leads(), qk.pipeline()]) {
          client.invalidateQueries({ queryKey: key });
        }
      },
    },
  });
}

export function useChangeStage() {
  const client = useQueryClient();
  const { currency, mode } = useWorkspaceDisplay();
  return useOptimistic<StageVars, Lead & { open_task_count?: number }>({
    mutationFn: ({ lead, status, lost_reason }) =>
      api.patch(`/api/leads/${lead.id}/status`, { status, lost_reason: status === "lost" ? lost_reason : null }),
    patches: ({ lead, status, lost_reason }) =>
      leadPatches([lead.id], (l) => ({
        ...l,
        status,
        lost_reason: status === "lost" ? (lost_reason ?? null) : null,
        stage_changed_at: new Date().toISOString(),
      })),
    undo: ({ lead, status, lost_reason }) => ({
      lead: { ...lead, status, lost_reason: lost_reason ?? null },
      status: lead.status,
      lost_reason: lead.lost_reason,
    }),
    successMessage: ({ lead, status }) => stageMessage(lead, status, mode, currency),
    onSuccess: (data, { lead, status }) => {
      const open = data?.open_task_count ?? 0;
      if ((status === "won" || status === "lost") && open > 0) offerToCloseTasks(client, lead, open);
    },
  });
}

export interface AssignVars {
  lead: Lead;
  assignee: UserBrief | null;
}

export function useAssign() {
  return useOptimistic<AssignVars, Lead>({
    mutationFn: ({ lead, assignee }) => api.patch(`/api/leads/${lead.id}/assign`, { assignee_id: assignee?.id ?? null }),
    patches: ({ lead, assignee }) =>
      leadPatches([lead.id], (l) => ({ ...l, assigned_to_id: assignee?.id ?? null, owner: assignee })),
    undo: ({ lead, assignee }) => ({ lead: { ...lead, assigned_to_id: assignee?.id ?? null, owner: assignee }, assignee: lead.owner }),
    successMessage: ({ lead, assignee }) => (assignee ? `${lead.name} assigned to ${assignee.full_name}` : `${lead.name} is unassigned`),
  });
}

/** Claim an unassigned lead: the caller becomes its owner. Undo gives it back to triage. */
export function useClaim() {
  const { me } = useWorkspaceDisplay();
  return useOptimistic<{ lead: Lead; release?: boolean }, Lead>({
    mutationFn: ({ lead, release }) => api.patch(`/api/leads/${lead.id}/assign`, { assignee_id: release ? null : (me?.id ?? null) }),
    patches: ({ lead, release }) =>
      leadPatches([lead.id], (l) => ({
        ...l,
        assigned_to_id: release ? null : (me?.id ?? null),
        owner: release || !me ? null : { id: me.id, full_name: me.full_name },
      })),
    undo: ({ lead, release }) => ({ lead, release: !release }),
    successMessage: ({ lead, release }) => (release ? "" : `${lead.name} is yours now`),
  });
}

export function useArchive() {
  return useOptimistic<{ lead: Lead; restore?: boolean }, Lead>({
    mutationFn: ({ lead, restore }) => api.post(`/api/leads/${lead.id}/${restore ? "restore" : "archive"}`),
    patches: ({ lead, restore }) =>
      restore
        ? leadPatches([lead.id], (l) => ({ ...l, archived_at: null }))
        : leadPatches([lead.id], (l) => ({ ...l, archived_at: new Date().toISOString() }), { remove: true }),
    undo: ({ lead, restore }) => ({ lead, restore: !restore }),
    successMessage: ({ lead, restore }) => (restore ? `${lead.name} restored` : `${lead.name} archived`),
  });
}

export type LeadEditable = Partial<
  Pick<Lead, "name" | "email" | "phone" | "company" | "company_size" | "value_amount" | "expected_close_date" | "source" | "message">
>;

export function usePatchLead() {
  return useOptimistic<{ lead: Lead; changes: LeadEditable }, Lead>({
    mutationFn: ({ lead, changes }) => api.patch(`/api/leads/${lead.id}`, changes),
    patches: ({ lead, changes }) => leadPatches([lead.id], (l) => ({ ...l, ...changes })),
  });
}

export interface LeadCreateBody {
  name: string;
  email: string;
  phone?: string | null;
  company?: string | null;
  company_size?: string | null;
  message?: string | null;
  source?: string;
  value_amount?: number | null;
  expected_close_date?: string | null;
  assignee_id?: string | null;
}

export interface DuplicateLead {
  id: string;
  name: string;
  company: string | null;
  status: StageKey;
}

export function useCreateLead() {
  return useOptimistic<LeadCreateBody, { lead: Lead; duplicates: DuplicateLead[] }>({
    mutationFn: (body) => api.post("/api/leads", body),
    patches: () => touch(qk.leads(), qk.pipeline(), qk.today()),
    successMessage: (body) => `${body.name} added`,
  });
}

export interface LogBody {
  kind: ActivityKind;
  outcome?: ActivityOutcome | null;
  content: string;
  occurred_at?: string;
  next_task?: { title: string; kind: TaskKind; due_at: string | null; due_has_time: boolean };
}

/** Log a call, email, meeting, WhatsApp or note on a lead. The entry is put
 *  at the top of every cached timeline of the lead at once. */
export function useLogActivity() {
  const { me } = useWorkspaceDisplay();
  return useOptimistic<{ leadId: string; body: LogBody; message?: string }, unknown>({
    mutationFn: ({ leadId, body }) => api.post(`/api/leads/${leadId}/activities`, body),
    patches: ({ leadId, body }) => {
      const now = new Date().toISOString();
      const entry: TimelineItem = {
        type: "activity",
        at: body.occurred_at ?? now,
        id: `pending-${now}`,
        actor: me ? { id: me.id, full_name: me.full_name } : null,
        kind: body.kind,
        outcome: body.outcome ?? null,
        content: body.content,
        occurred_at: body.occurred_at ?? now,
        created_at: now,
        edited_at: null,
      };
      return leadPatches([leadId], (l) => ({ ...l, last_activity_at: now })).concat(
        [{ key: qk.timeline(leadId), update: (old) => prependTimeline(old, entry) }],
        touch(qk.tasks()),
      );
    },
    successMessage: ({ message }) => message ?? "Logged",
  });
}

function prependTimeline(old: unknown, entry: TimelineItem): unknown {
  const page = old as TimelineResponse | undefined;
  return page && Array.isArray(page.items) ? { ...page, items: [entry, ...page.items] } : old;
}

// ---------------------------------------------------------------- bulk

export type BulkAction = "assign" | "status" | "tag_add" | "tag_remove" | "archive" | "restore" | "unarchive";

export interface PreviousState {
  id: string;
  assignee_id: string | null;
  status: StageKey;
  lost_reason: string | null;
}

export interface BulkResult {
  updated: number;
  skipped: Array<{ id: string; reason: string }>;
  previous: PreviousState[];
}

/** Undo of a bulk archive: one POST /restore per lead, at most `limit` at a
 *  time (up to 200 leads). Every lead is tried; the first error is thrown at
 *  the end so the caller still shows its error toast and refetches. */
export async function restoreEach(ids: string[], limit = 6): Promise<void> {
  const queue = [...ids];
  let firstError: unknown = null;
  const worker = async () => {
    for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
      try {
        await api.post(`/api/leads/${id}/restore`);
      } catch (error) {
        firstError ??= error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, ids.length) }, worker));
  if (firstError !== null) throw firstError;
}

export interface BulkVars {
  ids: string[];
  action: BulkAction;
  payload?: Record<string, unknown>;
  /** For the optimistic patch and the toast. */
  assignee?: UserBrief | null;
  tag?: TagBrief;
}

function bulkMessage(vars: BulkVars, data: BulkResult, mode: "themed" | "plain"): string {
  const n = data.updated;
  const leads = plural(n, "lead");
  let text: string;
  switch (vars.action) {
    case "assign":
      text = vars.assignee ? `Assigned ${leads} to ${vars.assignee.full_name}` : `Unassigned ${leads}`;
      break;
    case "status":
      text = `Moved ${leads} to ${stageLabel(String(vars.payload?.status ?? "new"), mode)}`;
      break;
    case "tag_add":
      text = `Tagged ${leads} ${vars.tag ? `"${vars.tag.name}"` : ""}`.trim();
      break;
    case "tag_remove":
      text = `Removed the tag from ${leads}`;
      break;
    case "archive":
      text = `Archived ${leads}`;
      break;
    default:
      return "";
  }
  return data.skipped.length ? `${text} · ${data.skipped.length} skipped` : text;
}

export function useBulk() {
  const client = useQueryClient();
  const { mode } = useWorkspaceDisplay();
  return useOptimistic<BulkVars, BulkResult>({
    mutationFn: async ({ ids, action, payload }) => {
      if (action === "unarchive") {
        // Bulk "restore" is Undo for owner and stage; archive is undone per lead.
        await restoreEach(ids);
        return { updated: ids.length, skipped: [], previous: [] };
      }
      return api.post<BulkResult>("/api/leads/bulk", { ids, action, payload: payload ?? {} });
    },
    patches: ({ ids, action, payload, assignee, tag }) => {
      switch (action) {
        case "assign":
          return leadPatches(ids, (l) => ({ ...l, assigned_to_id: assignee?.id ?? null, owner: assignee ?? null }));
        case "status": {
          const status = payload?.status as StageKey;
          const reason = (payload?.lost_reason as string | undefined) ?? null;
          return leadPatches(ids, (l) => ({ ...l, status, lost_reason: status === "lost" ? reason : null }));
        }
        case "tag_add":
          return tag ? leadPatches(ids, (l) => (l.tags.some((t) => t.id === tag.id) ? l : { ...l, tags: [...l.tags, tag] })) : touch(qk.leads());
        case "tag_remove":
          return leadPatches(ids, (l) => ({ ...l, tags: l.tags.filter((t) => t.id !== payload?.tag_id) }));
        case "archive":
          return leadPatches(ids, (l) => ({ ...l, archived_at: new Date().toISOString() }), { remove: true });
        case "unarchive":
          return leadPatches(ids, (l) => ({ ...l, archived_at: null }));
        case "restore": {
          const items = (payload?.items ?? []) as PreviousState[];
          const byId = new Map(items.map((i) => [i.id, i]));
          return leadPatches([...byId.keys()], (l) => {
            const prev = byId.get(l.id);
            if (!prev) return l;
            return { ...l, status: prev.status, lost_reason: prev.lost_reason, assigned_to_id: prev.assignee_id, owner: ownerFromUsers(client, prev.assignee_id) };
          });
        }
      }
    },
    undo: (vars, data) => {
      const changed = data.previous.map((p) => p.id);
      if (vars.action === "archive") return { ids: changed, action: "unarchive" };
      if (vars.action === "tag_add" || vars.action === "tag_remove") {
        return { ids: changed, action: vars.action === "tag_add" ? "tag_remove" : "tag_add", payload: vars.payload, tag: vars.tag };
      }
      return { ids: [], action: "restore", payload: { items: data.previous } };
    },
    successMessage: (vars, data) => bulkMessage(vars, data, mode),
  });
}
