// Task editor (spec §7.8): title, kind, date, optional time, owner (admins),
// Done / Reopen, Snooze, Delete and "Add to calendar" (the task's .ics).
// TaskEditor fills the right pane at ≥1280; TaskSheet wraps it in a bottom
// sheet on phones and is the "New task" sheet everywhere.
import { CalendarPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { addDays, localDateKey, localTime, zonedToUtc } from "../../lib/dates";
import type { Task, TaskKind } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button, buttonClass } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Sheet } from "../../ui/Sheet";
import { TextInput } from "../../ui/TextInput";
import { TASK_KIND_LABELS } from "../leads/LeadsTable";
import { useTeam } from "../leads/NewLeadDialog";
import { SNOOZE_LABELS, useCompleteTask, useCreateTask, useDeleteTask, useSnoozeTask, useUpdateTask, type SnoozePreset } from "./taskMutations";

const KIND_OPTIONS = (["call", "email", "meeting", "todo"] as TaskKind[]).map((k) => ({ value: k, label: TASK_KIND_LABELS[k] ?? k }));

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** The editor's date and time fields from a task's due_at, in `tz`. */
function dueFields(task: Task | null, tz: string): { date: string; time: string } {
  if (!task?.due_at) return { date: "", time: "" };
  const due = new Date(task.due_at);
  const date = localDateKey(due, tz);
  if (!task.due_has_time) return { date, time: "" };
  const t = localTime(due, tz);
  return { date, time: `${pad(t.hour)}:${pad(t.minute)}` };
}

/** due_at for the API: an instant when a time is set, else the plain date (server ends the day). */
export function dueBody(date: string, time: string, tz: string): { due_at: string | null; due_has_time: boolean } {
  if (!date) return { due_at: null, due_has_time: false };
  if (!time) return { due_at: date, due_has_time: false };
  const [h, m] = time.split(":").map(Number);
  return { due_at: zonedToUtc(date, h, m, tz).toISOString(), due_has_time: true };
}

export function TaskEditor({ task, onDone }: { task: Task | null; onDone?: () => void }) {
  const me = useSignedInMe();
  const tz = me.timezone;
  const isAdmin = me.role === "admin";
  const { data: team = [] } = useTeam({ enabled: isAdmin });
  const create = useCreateTask();
  const update = useUpdateTask();
  const complete = useCompleteTask();
  const snooze = useSnoozeTask();
  const remove = useDeleteTask();
  const initial = dueFields(task, tz);
  const [title, setTitle] = useState(task?.title ?? "");
  const [kind, setKind] = useState<TaskKind>(task?.kind ?? "todo");
  const [date, setDate] = useState(initial.date || (task ? "" : addDays(localDateKey(new Date(), tz), 0)));
  const [time, setTime] = useState(initial.time);
  const [assignee, setAssignee] = useState(task?.assignee?.id ?? me.id);
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError("Give the task a title.");
    const body = { title: title.trim(), kind, ...dueBody(date, time, tz), ...(isAdmin ? { assignee_id: assignee } : {}) };
    if (task) update.mutate({ task, body });
    else create.mutate(body);
    onDone?.();
  }

  const done = !!task?.done_at;
  return (
    <form onSubmit={submit} aria-label={task ? "Edit task" : "New task"} className="flex flex-col gap-4">
      <Field label="Task" error={error}>
        {(c) => (
          <TextInput
            {...c}
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              setError(null);
            }}
            placeholder="Call Priya"
          />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kind">{(c) => <Select {...c} value={kind} options={KIND_OPTIONS} onChange={(e) => setKind(e.target.value as TaskKind)} />}</Field>
        {isAdmin && team.length > 0 ? (
          <Field label="Owner">
            {(c) => (
              <Select
                {...c}
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                options={team.filter((u) => u.is_active || u.id === assignee).map((u) => ({ value: u.id, label: u.id === me.id ? `${u.full_name} (me)` : u.full_name }))}
              />
            )}
          </Field>
        ) : (
          <div />
        )}
        <Field label="Due date" optional>
          {(c) => <TextInput {...c} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label="Time" optional>
          {(c) => <TextInput {...c} type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} />}
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {task && (
          <Button type="button" variant="ghost" onClick={() => complete.mutate({ task, reopen: done })}>
            {done ? "Reopen" : "Mark done"}
          </Button>
        )}
        <Button type="submit" variant="primary">
          {task ? "Save task" : "Add task"}
        </Button>
      </div>
      {task && (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          {!done && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-ink-3">Snooze</span>
              {(Object.keys(SNOOZE_LABELS) as SnoozePreset[]).map((preset) => (
                <Button key={preset} type="button" size="sm" variant="secondary" onClick={() => snooze.mutate({ task, preset })}>
                  {SNOOZE_LABELS[preset]}
                </Button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <a href={`/api/tasks/${task.id}.ics`} className={buttonClass("secondary", "sm")} download>
              <CalendarPlus aria-hidden className="size-4" strokeWidth={1.75} />
              Add to calendar
            </a>
            <Button
              type="button"
              size="sm"
              variant="danger"
              className="ml-auto"
              onClick={() => {
                remove.mutate(task);
                onDone?.();
              }}
            >
              Delete task
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}

export function TaskSheet({ open, onOpenChange, task }: { open: boolean; onOpenChange: (open: boolean) => void; task: Task | null }) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={task ? task.title : "New task"}>
      {open && <TaskEditor key={task?.id ?? "new"} task={task} onDone={() => onOpenChange(false)} />}
    </Sheet>
  );
}
