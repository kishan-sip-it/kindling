// Task changes shared by Today, the Tasks page and lead detail: complete
// (Undo reopens), snooze, create. Optimistic on Today and the task lists.
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Paged, Task, TaskKind, Today } from "../../lib/types";
import { useOptimistic, type CachePatch } from "../../lib/useOptimistic";
import { touch } from "../leads/leadMutations";

export type SnoozePreset = "1d" | "3d" | "next_monday";

export const SNOOZE_LABELS: Record<SnoozePreset, string> = {
  "1d": "Tomorrow",
  "3d": "In 3 days",
  next_monday: "Next Monday",
};

/** Takes a task off Today's Overdue and Due today lists (completed or snoozed). */
function dropFromToday(taskId: string): CachePatch {
  return {
    key: qk.today(),
    update: (old) => {
      if (!old || typeof old !== "object") return old;
      const today = old as Today;
      const overdue = today.overdue.filter((t) => t.id !== taskId);
      const dueToday = today.due_today.filter((t) => t.id !== taskId);
      const lostOverdue = today.overdue.length - overdue.length;
      return {
        ...today,
        overdue,
        due_today: dueToday,
        overdue_total: Math.max(0, today.overdue_total - lostOverdue),
        due_today_total: Math.max(0, today.due_today_total - (today.due_today.length - dueToday.length)),
        kpis: { ...today.kpis, overdue_tasks: Math.max(0, today.kpis.overdue_tasks - lostOverdue) },
      };
    },
  };
}

function patchTaskLists(taskId: string, update: (t: Task) => Task): CachePatch {
  return {
    key: qk.tasks(),
    update: (old) => {
      if (!old || typeof old !== "object" || !Array.isArray((old as Paged<Task>).items)) return old;
      const page = old as Paged<Task>;
      return { ...page, items: page.items.map((t) => (t.id === taskId ? update(t) : t)) };
    },
  };
}

function leadKeys(task: Task): CachePatch[] {
  return task.lead_id ? touch(qk.lead(task.lead_id), qk.timeline(task.lead_id), qk.leads()) : [];
}

/** `onReopened` runs once a reopen (the toast's Undo) has been saved. */
export function useCompleteTask({ onReopened }: { onReopened?: (task: Task) => void } = {}) {
  return useOptimistic<{ task: Task; reopen?: boolean }, Task>({
    mutationFn: ({ task, reopen }) => api.post(`/api/tasks/${task.id}/${reopen ? "reopen" : "complete"}`, reopen ? undefined : {}),
    patches: ({ task, reopen }) => [
      ...(reopen ? touch(qk.today()) : [dropFromToday(task.id)]),
      patchTaskLists(task.id, (t) => ({ ...t, done_at: reopen ? null : new Date().toISOString() })),
      ...leadKeys(task),
    ],
    undo: ({ task, reopen }) => ({ task, reopen: !reopen }),
    successMessage: ({ task, reopen }) => (reopen ? "" : `Done: ${task.title}`),
    onSuccess: (_data, { task, reopen }) => {
      if (reopen) onReopened?.(task);
    },
  });
}

export function useSnoozeTask() {
  return useOptimistic<{ task: Task; preset: SnoozePreset }, Task>({
    mutationFn: ({ task, preset }) => api.post(`/api/tasks/${task.id}/snooze`, { preset }),
    patches: ({ task }) => [dropFromToday(task.id), ...touch(qk.tasks()), ...leadKeys(task)],
    successMessage: ({ preset }) => `Snoozed to ${SNOOZE_LABELS[preset].toLowerCase()}`,
  });
}

/** Relative due days the server resolves in the assignee's timezone (so
 *  "Call tomorrow" is the owner's tomorrow, wherever the viewer is). */
export type DuePreset = "tomorrow" | "in_3_days";

export interface TaskCreateBody {
  title: string;
  kind: TaskKind;
  /** A date ("2026-03-10") or an instant; leave out when `due_preset` is sent. */
  due_at?: string | null;
  due_has_time?: boolean;
  due_preset?: DuePreset;
  assignee_id?: string | null;
  lead_id?: string | null;
}

/** "Call tomorrow" / "Email in 3 days" for a lead: a date-only task for its owner. */
export function presetTask(lead: { id: string; name: string; assigned_to_id: string | null }, preset: DuePreset): TaskCreateBody {
  const call = preset === "tomorrow";
  return {
    title: `${call ? "Call" : "Email"} ${lead.name}`,
    kind: call ? "call" : "email",
    due_preset: preset,
    lead_id: lead.id,
    assignee_id: lead.assigned_to_id,
  };
}

export function useCreateTask() {
  return useOptimistic<TaskCreateBody, Task>({
    mutationFn: (body) => api.post("/api/tasks", body),
    patches: (body) => [
      ...touch(qk.today(), qk.tasks(), qk.leads(), qk.pipeline()),
      ...(body.lead_id ? touch(qk.lead(body.lead_id), qk.timeline(body.lead_id)) : []),
    ],
    successMessage: (body) => `Next step set: ${body.title}`,
  });
}

/** "YYYY-MM-DD" in `tz`, `days` after `now` (date-only due dates are local
 *  days). Relative next steps for a lead ("Call tomorrow") use `presetTask`
 *  instead, so the server counts the days in the assignee's timezone. */
export function localDatePlus(days: number, tz: string, now: Date = new Date()): string {
  let zone = tz;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: zone });
  } catch {
    zone = "UTC";
  }
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export interface TaskUpdateBody {
  title?: string;
  kind?: TaskKind;
  due_at?: string | null;
  due_has_time?: boolean;
  assignee_id?: string | null;
}

/** PATCH /api/tasks/{id}: edits and week-strip reschedules (optimistic). */
export function useUpdateTask() {
  return useOptimistic<{ task: Task; body: TaskUpdateBody; message?: string }, Task>({
    mutationFn: ({ task, body }) => api.patch(`/api/tasks/${task.id}`, body),
    patches: ({ task, body }) => [
      patchTaskLists(task.id, (t) => ({
        ...t,
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
        ...(body.due_at !== undefined && (body.due_at === null || body.due_at.includes("T")) ? { due_at: body.due_at } : {}),
        ...(body.due_has_time !== undefined ? { due_has_time: body.due_has_time } : {}),
      })),
      ...touch(qk.today()),
      ...leadKeys(task),
    ],
    successMessage: ({ message }) => message ?? "Task saved",
  });
}

export function useDeleteTask() {
  return useOptimistic<Task, void>({
    mutationFn: (task) => api.del(`/api/tasks/${task.id}`),
    patches: (task) => [
      {
        key: qk.tasks(),
        update: (old) => {
          if (!old || typeof old !== "object" || !Array.isArray((old as Paged<Task>).items)) return old;
          const page = old as Paged<Task>;
          return { ...page, items: page.items.filter((t) => t.id !== task.id), total: Math.max(0, page.total - 1) };
        },
      },
      dropFromToday(task.id),
      ...leadKeys(task),
    ],
    successMessage: (task) => `Deleted: ${task.title}`,
  });
}
