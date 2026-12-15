// Leads table, ≥768 (spec §7.5): sticky header, 44 px rows, a 4 px left edge
// in the stage colour, the name is a real link, shift-click selects a range.
import { ArrowDown, ArrowUp } from "lucide-react";
import type { MouseEvent } from "react";
import { Link } from "react-router-dom";
import { formatDue, formatRelative } from "../../lib/format";
import { getStage } from "../../lib/stages";
import type { Lead, LeadSort, StageLabelMode, TaskKind } from "../../lib/types";
import { Avatar } from "../../ui/Avatar";
import { cn } from "../../ui/cn";
import { HeatBar } from "../../ui/HeatBar";
import { Money } from "../../ui/Money";
import { StagePill } from "../../ui/StagePill";

export const TASK_KIND_LABELS: Record<TaskKind, string> = { call: "Call", email: "Email", meeting: "Meeting", todo: "To-do" };

export function NextStep({ lead, tz, className }: { lead: Lead; tz: string; className?: string }) {
  const task = lead.next_task;
  if (!task) return <span className={cn("text-ink-3", className)}>No next step</span>;
  const due = formatDue(task, tz);
  const text = task.due_at ? `${TASK_KIND_LABELS[task.kind] ?? "To-do"} · ${due.text}` : TASK_KIND_LABELS[task.kind] ?? "To-do";
  return (
    <span title={task.title} className={cn(due.overdue ? "font-semibold text-ember" : "text-ink-2", className)}>
      {text}
      {due.overdue && <span className="sr-only"> (overdue)</span>}
    </span>
  );
}

export interface SelectionProps {
  selected: Set<string>;
  /** Toggle one row; `range` (shift held) selects from the last clicked row. */
  onToggle: (id: string, range: boolean) => void;
  onToggleAll: (checked: boolean) => void;
}

type SortColumn = { asc: LeadSort; desc: LeadSort; first: "asc" | "desc" };

const SORTS: Record<string, SortColumn> = {
  name: { asc: "name", desc: "name", first: "asc" },
  value: { asc: "value", desc: "-value", first: "desc" },
  next: { asc: "next_due", desc: "next_due", first: "asc" },
  activity: { asc: "last_activity_at", desc: "-last_activity_at", first: "desc" },
  created: { asc: "created_at", desc: "-created_at", first: "desc" },
};

function SortHeader({
  column,
  label,
  sort,
  onSort,
  align = "left",
}: {
  column: keyof typeof SORTS;
  label: string;
  sort: LeadSort;
  onSort: (sort: LeadSort) => void;
  align?: "left" | "right";
}) {
  const s = SORTS[column];
  const oneWay = s.asc === s.desc;
  const isDesc = !oneWay && sort === s.desc;
  const isAsc = sort === s.asc && !isDesc;
  const active = isAsc || isDesc;
  const next = oneWay ? s.asc : isDesc ? s.asc : isAsc ? s.desc : s[s.first];
  const Icon = isDesc ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      onClick={() => onSort(next)}
      className={cn("inline-flex items-center gap-1 hover:text-ink", align === "right" && "flex-row-reverse", active && "text-ink")}
    >
      {label}
      {active && <Icon aria-hidden className="size-3.5" strokeWidth={1.75} />}
      <span className="sr-only">{active ? (isDesc ? ", sorted descending" : ", sorted ascending") : ", sort"}</span>
    </button>
  );
}

const th = "sticky top-0 z-10 h-10 whitespace-nowrap border-b border-line bg-sunken px-2.5 text-left text-xs font-semibold text-ink-2";
const td = "h-11 border-b border-line px-2.5 align-middle";

export function LeadsTable({
  leads,
  selected,
  onToggle,
  onToggleAll,
  activeId,
  onActivate,
  sort,
  onSort,
  currency,
  mode,
  tz,
}: SelectionProps & {
  leads: Lead[];
  activeId: string | null;
  onActivate: (id: string) => void;
  sort: LeadSort;
  onSort: (sort: LeadSort) => void;
  currency: string;
  mode: StageLabelMode;
  tz: string;
}) {
  const allChecked = leads.length > 0 && leads.every((l) => selected.has(l.id));
  const someChecked = !allChecked && leads.some((l) => selected.has(l.id));

  function rowClick(event: MouseEvent<HTMLTableRowElement>, id: string) {
    const target = event.target as HTMLElement;
    if (target.closest("a, button, input, label")) return;
    onActivate(id);
  }

  return (
    <div className="rounded-card border border-line bg-surface [overflow-x:clip]">
      <table className="w-full border-separate border-spacing-0 text-base">
        <caption className="sr-only">Leads</caption>
        <thead>
          <tr>
            <th scope="col" className={cn(th, "w-11 rounded-tl-card pl-4")}>
              <input
                type="checkbox"
                aria-label="Select all on this page"
                className="size-4 accent-[var(--ember)]"
                checked={allChecked}
                ref={(el) => {
                  if (el) el.indeterminate = someChecked;
                }}
                onChange={(e) => onToggleAll(e.target.checked)}
              />
            </th>
            <th scope="col" className={cn(th, "w-[28%]")}>
              <SortHeader column="name" label="Name" sort={sort} onSort={onSort} />
            </th>
            <th scope="col" className={cn(th, "hidden w-[17%] lg:table-cell")}>Company</th>
            <th scope="col" className={th}>Stage</th>
            <th scope="col" className={cn(th, "text-right")}>
              <SortHeader column="value" label="Value" sort={sort} onSort={onSort} align="right" />
            </th>
            <th scope="col" className={cn(th, "w-[19%]")}>Owner</th>
            <th scope="col" className={cn(th, "w-[15%]")}>
              <SortHeader column="next" label="Next step" sort={sort} onSort={onSort} />
            </th>
            <th scope="col" className={cn(th, "hidden xl:table-cell")}>
              <SortHeader column="activity" label="Last activity" sort={sort} onSort={onSort} />
            </th>
            <th scope="col" className={cn(th, "hidden xl:table-cell rounded-tr-card")}>
              <SortHeader column="created" label="Created" sort={sort} onSort={onSort} />
            </th>
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => {
            const checked = selected.has(lead.id);
            const active = lead.id === activeId;
            return (
              <tr
                key={lead.id}
                onClick={(e) => rowClick(e, lead.id)}
                aria-selected={active || undefined}
                data-active={active || undefined}
                className={cn("group cursor-default", checked || active ? "bg-sunken" : "hover:bg-sunken")}
              >
                <td className={cn(td, "pl-4")} style={{ boxShadow: `inset 4px 0 0 ${getStage(lead.status).dot}` }}>
                  <input
                    type="checkbox"
                    aria-label={`Select ${lead.name}`}
                    className="size-4 accent-[var(--ember)]"
                    checked={checked}
                    onClick={(e) => onToggle(lead.id, e.shiftKey)}
                    onChange={() => {}}
                  />
                </td>
                <td className={cn(td, "max-w-0")}>
                  <Link to={`/leads/${lead.id}`} className="block min-w-0 outline-offset-0">
                    <span className="block truncate font-semibold text-ink group-hover:underline">{lead.name}</span>
                    <span className="block truncate text-sm text-ink-3">{lead.email}</span>
                  </Link>
                </td>
                <td className={cn(td, "hidden max-w-0 truncate text-ink-2 lg:table-cell")}>{lead.company || <span className="text-ink-3">—</span>}</td>
                <td className={cn(td, "whitespace-nowrap")}>
                  <span className="flex items-center gap-1.5">
                    <StagePill stage={lead.status} mode={mode} />
                    <HeatBar stage={lead.status} />
                  </span>
                </td>
                <td className={cn(td, "whitespace-nowrap text-right")}>
                  <Money amount={lead.value_amount} currency={lead.currency || currency} className={lead.value_amount == null ? "text-ink-3" : "text-ink"} />
                </td>
                <td className={cn(td, "max-w-0")}>
                  <span className="flex min-w-0 items-center gap-2">
                    <Avatar name={lead.owner?.full_name} size="sm" />
                    <span className={cn("truncate", lead.owner ? "text-ink-2" : "text-ink-3")}>{lead.owner?.full_name ?? "Unassigned"}</span>
                  </span>
                </td>
                <td className={cn(td, "max-w-0")}>
                  <NextStep lead={lead} tz={tz} className="block truncate" />
                </td>
                <td className={cn(td, "hidden whitespace-nowrap text-ink-2 xl:table-cell")}>
                  <span className="num">{lead.last_activity_at ? formatRelative(lead.last_activity_at) : "—"}</span>
                </td>
                <td className={cn(td, "hidden whitespace-nowrap text-ink-2 xl:table-cell")}>
                  <span className="num">{formatRelative(lead.created_at)}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
