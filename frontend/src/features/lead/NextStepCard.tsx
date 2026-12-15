// The next-step card (spec §7.7): the lead's next open task with "Done", or
// an ember "No next step" with Call tomorrow, Email in 3 days, Pick a date.
// Relative presets are resolved by the server in the owner's timezone.
import { Check } from "lucide-react";
import { forwardRef, useState, type FormEvent } from "react";
import { formatDue } from "../../lib/format";
import type { LeadDetail, Task, TaskBrief } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { TextInput } from "../../ui/TextInput";
import { TASK_KIND_LABELS } from "../leads/LeadsTable";
import { localDatePlus, presetTask, useCompleteTask, useCreateTask } from "../tasks/taskMutations";

/** A Task for the shared task mutations, from the brief the lead carries. */
export function taskFromBrief(brief: TaskBrief, lead: Pick<LeadDetail, "id" | "name" | "company" | "status" | "owner">): Task {
  return {
    ...brief,
    done_at: null,
    bucket: "today",
    assignee: lead.owner,
    created_by_id: "",
    lead_id: lead.id,
    lead: { id: lead.id, name: lead.name, company: lead.company, status: lead.status },
    created_at: null,
    updated_at: null,
  };
}

export const NextStepCard = forwardRef<HTMLElement, { lead: LeadDetail; canEdit: boolean; tz: string; className?: string }>(function NextStepCard(
  { lead, canEdit, tz, className },
  ref,
) {
  const create = useCreateTask();
  const complete = useCompleteTask();
  const [picking, setPicking] = useState(false);
  const [date, setDate] = useState(() => localDatePlus(1, tz));
  const next = lead.next_task ?? lead.open_tasks?.[0] ?? null;
  const due = next ? formatDue(next, tz) : null;

  function pickDate(event: FormEvent) {
    event.preventDefault();
    if (!date) return;
    create.mutate({
      title: `Follow up with ${lead.name}`,
      kind: "todo",
      due_at: date,
      due_has_time: false,
      lead_id: lead.id,
      assignee_id: lead.assigned_to_id,
    });
    setPicking(false);
  }

  return (
    <section
      ref={ref}
      aria-labelledby="next-step-title"
      className={cn("rounded-card border bg-surface p-4", next ? "border-line" : "border-ember", className)}
    >
      <h2 id="next-step-title" className="text-xs font-semibold text-ink-3">
        Next step
      </h2>
      {next && due ? (
        <div className="mt-1 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-base font-semibold text-ink">{next.title}</p>
            <p className={cn("text-sm", due.overdue ? "font-semibold text-ember" : "text-ink-2")}>
              {TASK_KIND_LABELS[next.kind] ?? "To-do"} · {due.text}
              {due.overdue && <span className="sr-only"> (overdue)</span>}
            </p>
          </div>
          {canEdit && (
            <Button
              size="sm"
              icon={<Check aria-hidden className="size-4" strokeWidth={2} />}
              onClick={() => complete.mutate({ task: taskFromBrief(next, lead) })}
            >
              Done
            </Button>
          )}
        </div>
      ) : (
        <div className="mt-1 flex flex-col gap-3">
          <p className="text-base font-semibold text-ember">No next step</p>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => create.mutate(presetTask(lead, "tomorrow"))}>
                Call tomorrow
              </Button>
              <Button size="sm" onClick={() => create.mutate(presetTask(lead, "in_3_days"))}>
                Email in 3 days
              </Button>
              <Button size="sm" variant="ghost" aria-expanded={picking} onClick={() => setPicking((v) => !v)}>
                Pick a date
              </Button>
            </div>
          )}
          {picking && (
            <form onSubmit={pickDate} className="flex flex-wrap items-end gap-2">
              <Field label="Follow up on" className="min-w-[160px] flex-1">
                {(c) => <TextInput {...c} type="date" value={date} required onChange={(e) => setDate(e.target.value)} />}
              </Field>
              <Button type="submit" size="sm" variant="primary" loading={create.isPending}>
                Set next step
              </Button>
            </form>
          )}
        </div>
      )}
    </section>
  );
});
