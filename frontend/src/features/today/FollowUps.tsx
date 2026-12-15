// My follow-ups (spec §7.4): overdue, then due today. The checkbox completes
// the task (Undo reopens), then "Log what happened?" opens inline; snooze menu.
import { AlarmClock } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { formatDue } from "../../lib/format";
import type { ActivityKind, Task } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { IconButton } from "../../ui/IconButton";
import { Menu } from "../../ui/Menu";
import { TASK_KIND_LABELS } from "../leads/LeadsTable";
import { SNOOZE_LABELS, useCompleteTask, useSnoozeTask, type SnoozePreset } from "../tasks/taskMutations";
import { LogWhatHappened } from "./LogWhatHappened";
import { Section, SectionEmpty, rowClass } from "./Section";

const LOG_KIND: Record<Task["kind"], ActivityKind> = { call: "call", email: "email", meeting: "meeting", todo: "note" };

function TaskRow({
  task,
  tz,
  showOwner,
  onComplete,
  onSnooze,
}: {
  task: Task;
  tz: string;
  showOwner: boolean;
  onComplete: (task: Task) => void;
  onSnooze: (task: Task, preset: SnoozePreset) => void;
}) {
  const due = formatDue(task, tz);
  return (
    <li className={rowClass}>
      <input
        type="checkbox"
        aria-label={`Complete: ${task.title}`}
        className="size-5 shrink-0 accent-[var(--ember)] md:size-4"
        checked={false}
        onChange={() => onComplete(task)}
      />
      <div className="min-w-0 flex-1">
        <p className="truncate text-base text-ink">{task.title}</p>
        {/* `relative`: the sr-only "(overdue)" is absolutely positioned; this
            keeps it inside the truncating line instead of past the page edge. */}
        <p className="relative truncate text-sm text-ink-2">
          <span className={cn(due.overdue && "font-semibold text-ember")}>
            {TASK_KIND_LABELS[task.kind]} · {due.text}
            {due.overdue && <span className="sr-only"> (overdue)</span>}
          </span>
          {task.lead && (
            <>
              {" · "}
              <Link to={`/leads/${task.lead.id}`} className="hover:text-ink hover:underline">
                {task.lead.name}
              </Link>
            </>
          )}
          {showOwner && task.assignee && <span className="text-ink-3"> · {task.assignee.full_name}</span>}
        </p>
      </div>
      <Menu
        label="Snooze"
        align="end"
        items={(Object.keys(SNOOZE_LABELS) as SnoozePreset[]).map((preset) => ({ label: SNOOZE_LABELS[preset], onSelect: () => onSnooze(task, preset) }))}
        trigger={<IconButton label={`Snooze ${task.title}`} icon={<AlarmClock aria-hidden className="size-4" strokeWidth={1.75} />} />}
      />
    </li>
  );
}

export function FollowUps({
  overdue,
  dueToday,
  total,
  viewAll,
  showOwner,
  className,
}: {
  overdue: Task[];
  dueToday: Task[];
  total: number;
  viewAll: string;
  showOwner: boolean;
  className?: string;
}) {
  const me = useSignedInMe();
  // Tasks completed here that still offer "Log what happened?". A task
  // leaves this list when it is logged or skipped, when completing it fails,
  // or when the toast's Undo reopens it (it then shows as a row again).
  const [done, setDone] = useState<Task[]>([]);
  const forget = (id: string) => setDone((d) => d.filter((x) => x.id !== id));
  const complete = useCompleteTask({ onReopened: (task) => forget(task.id) });
  const snooze = useSnoozeTask();
  const tasks = [...overdue, ...dueToday].filter((t) => !done.some((d) => d.id === t.id));

  function onComplete(task: Task) {
    if (task.lead_id) setDone((d) => [...d, task]);
    // The error toast comes from useOptimistic; here only the prompt goes.
    complete.mutateAsync({ task }).catch(() => forget(task.id));
  }

  return (
    <Section title="My follow-ups" count={total} shown={overdue.length + dueToday.length} viewAll={viewAll} className={className}>
      {done.map((task) => (
        <div key={task.id}>
          <p className={cn(rowClass, "border-b-0 text-ink-3 line-through")}>{task.title}</p>
          <LogWhatHappened
            leadId={task.lead_id as string}
            leadName={task.lead?.name ?? "the lead"}
            initialKind={LOG_KIND[task.kind]}
            onDone={() => forget(task.id)}
          />
        </div>
      ))}
      {tasks.length ? (
        <ul>
          {tasks.map((task) => (
            <TaskRow key={task.id} task={task} tz={me.timezone} showOwner={showOwner} onComplete={onComplete} onSnooze={(t, preset) => snooze.mutate({ task: t, preset })} />
          ))}
        </ul>
      ) : (
        !done.length && (
          <SectionEmpty
            action={
              <Link to="/tasks?new=1" className={buttonClass("secondary", "sm")}>
                Plan tomorrow
              </Link>
            }
          >
            No follow-ups due. Nice work.
          </SectionEmpty>
        )
      )}
    </Section>
  );
}
