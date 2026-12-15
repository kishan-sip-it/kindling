// One task in the Tasks list (spec §7.8): done toggle, title (opens it),
// kind, due text, lead and owner.
import { Check } from "lucide-react";
import { Link } from "react-router-dom";
import { formatDue } from "../../lib/format";
import type { Task } from "../../lib/types";
import { Avatar } from "../../ui/Avatar";
import { cn } from "../../ui/cn";
import { TASK_KIND_LABELS } from "../leads/LeadsTable";

export function TaskRow({
  task,
  tz,
  selected,
  showOwner,
  onOpen,
  onToggle,
}: {
  task: Task;
  tz: string;
  selected?: boolean;
  showOwner?: boolean;
  onOpen: (task: Task) => void;
  onToggle: (task: Task) => void;
}) {
  const done = !!task.done_at;
  const due = formatDue(task, tz);
  return (
    <li
      className={cn(
        "flex min-h-[44px] items-center gap-3 border-b border-line px-3 py-2 last:border-b-0",
        selected && "bg-sunken",
      )}
    >
      <button
        type="button"
        onClick={() => onToggle(task)}
        aria-label={done ? `Reopen: ${task.title}` : `Mark done: ${task.title}`}
        aria-pressed={done}
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full border",
          done ? "border-ember bg-ember text-ember-ink" : "border-line text-transparent hover:border-ember hover:text-ember",
        )}
      >
        <Check aria-hidden className="size-3.5" strokeWidth={2} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 md:flex-row md:items-center md:gap-3">
        <button
          type="button"
          onClick={() => onOpen(task)}
          className={cn("min-w-0 truncate text-left text-base text-ink hover:underline", done && "text-ink-3 line-through")}
        >
          {task.title}
        </button>
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-ink-3 md:ml-auto md:shrink-0">
          <span>{TASK_KIND_LABELS[task.kind] ?? task.kind}</span>
          {task.lead && (
            <Link to={`/leads/${task.lead.id}`} className="max-w-[16ch] truncate text-ink-2 hover:text-ember hover:underline">
              {task.lead.name}
            </Link>
          )}
          <span className={cn("num", due.overdue && !done && "font-semibold text-danger")}>{due.text}</span>
          {showOwner && task.assignee && <Avatar name={task.assignee.full_name} size="sm" />}
        </span>
      </div>
    </li>
  );
}
