// Open tasks of a lead (spec §7.7) with Done, and a small "Add task" form.
import { Check } from "lucide-react";
import { useState, type FormEvent } from "react";
import { formatDue } from "../../lib/format";
import type { LeadDetail, TaskKind } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TextInput } from "../../ui/TextInput";
import { TASK_KIND_LABELS } from "../leads/LeadsTable";
import { useCompleteTask, useCreateTask } from "../tasks/taskMutations";
import { taskFromBrief } from "./NextStepCard";

const KIND_OPTIONS = (["call", "email", "meeting", "todo"] as TaskKind[]).map((k) => ({ value: k, label: TASK_KIND_LABELS[k] ?? k }));

export function TaskForm({ lead, onDone }: { lead: Pick<LeadDetail, "id" | "name" | "assigned_to_id">; onDone?: () => void }) {
  const create = useCreateTask();
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<TaskKind>("call");
  const [date, setDate] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return;
    create.mutate({ title: title.trim(), kind, due_at: date || null, due_has_time: false, lead_id: lead.id, assignee_id: lead.assigned_to_id });
    setTitle("");
    setDate("");
    onDone?.();
  }
  return (
    <form onSubmit={submit} aria-label="Add task" className="flex flex-col gap-3">
      <Field label="Task">
        {(c) => <TextInput {...c} value={title} required onChange={(e) => setTitle(e.target.value)} placeholder={`Call ${lead.name}`} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Kind">
          {(c) => <Select {...c} value={kind} options={KIND_OPTIONS} onChange={(e) => setKind(e.target.value as TaskKind)} />}
        </Field>
        <Field label="Due" optional>
          {(c) => <TextInput {...c} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
      </div>
      <Button type="submit" variant="primary" size="sm" className="self-end" disabled={!title.trim()}>
        Add task
      </Button>
    </form>
  );
}

export function TasksPanel({ lead, canEdit, tz, className }: { lead: LeadDetail; canEdit: boolean; tz: string; className?: string }) {
  const complete = useCompleteTask();
  const [adding, setAdding] = useState(false);
  const tasks = lead.open_tasks ?? [];
  return (
    <section aria-labelledby="tasks-title" className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="tasks-title" className="text-xs font-semibold text-ink-3">
          Open tasks <span className="num">{tasks.length}</span>
        </h2>
        {canEdit && (
          <Button size="sm" variant="ghost" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
            {adding ? "Cancel" : "Add task"}
          </Button>
        )}
      </div>
      {adding && <TaskForm lead={lead} onDone={() => setAdding(false)} />}
      {tasks.length ? (
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
          {tasks.map((t) => {
            const due = formatDue(t, tz);
            return (
              <li key={t.id} className="flex items-center gap-2 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-ink">{t.title}</p>
                  <p className={cn("text-xs", due.overdue ? "font-semibold text-ember" : "text-ink-3")}>
                    {TASK_KIND_LABELS[t.kind] ?? "To-do"} · {due.text}
                  </p>
                </div>
                {canEdit && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Done: ${t.title}`}
                    icon={<Check aria-hidden className="size-4" strokeWidth={2} />}
                    onClick={() => complete.mutate({ task: taskFromBrief(t, lead) })}
                  />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-ink-3">No open tasks.</p>
      )}
    </section>
  );
}
