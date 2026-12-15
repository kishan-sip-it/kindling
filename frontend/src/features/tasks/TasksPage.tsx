// Tasks `/tasks` (spec §7.8). Groups Overdue, Today, This week, Later,
// No date, Done (7 days); filters owner (Me / Team / person) and kind, all in
// the URL. 390: one list, edit in a bottom sheet. ≥1280: list + 360 px pane
// (task editor + lead preview). ≥1600: list | 7-day week strip | pane.
// `?new=1` (the "+ New → Task" menu and the `t` shortcut) opens the new-task sheet.
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Paged, Task, TaskBucket, TaskKind } from "../../lib/types";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { EmptyState } from "../../ui/EmptyState";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Skeleton, useDelayed } from "../../ui/Skeleton";
import { TASK_KIND_LABELS } from "../leads/LeadsTable";
import { useTeam } from "../leads/NewLeadDialog";
import { LeadPreview } from "../leads/PreviewPane";
import { QuickAdd } from "./QuickAdd";
import { TaskEditor, TaskSheet } from "./TaskSheet";
import { TaskRow } from "./TaskRow";
import { useCompleteTask } from "./taskMutations";
import { WeekStrip } from "./WeekStrip";

export const PANE_QUERY = "(min-width: 1280px)";
export const WEEK_QUERY = "(min-width: 1600px)";

const GROUPS: Array<{ bucket: TaskBucket; label: string }> = [
  { bucket: "overdue", label: "Overdue" },
  { bucket: "today", label: "Today" },
  { bucket: "week", label: "This week" },
  { bucket: "later", label: "Later" },
  { bucket: "none", label: "No date" },
  { bucket: "done", label: "Done (7 days)" },
];
const DUE_VALUES = new Set<string>(GROUPS.map((g) => g.bucket));
const KINDS: TaskKind[] = ["call", "email", "meeting", "todo"];

export function TasksPage() {
  const me = useSignedInMe();
  const tz = me.timezone;
  const [params, setParams] = useSearchParams();
  const pane = useMediaQuery(PANE_QUERY);
  const week = useMediaQuery(WEEK_QUERY);
  const owner = params.get("owner") || "me";
  const kind = params.get("kind") as TaskKind | null;
  const due = params.get("due");
  const dueFilter = due && DUE_VALUES.has(due) ? due : null;
  const selectedId = params.get("task");
  const creating = params.get("new") === "1";
  const { data: team = [] } = useTeam();
  const complete = useCompleteTask();
  const showSkeleton = useDelayed();

  const query = useQuery({
    queryKey: qk.tasks({ owner, due: dueFilter }),
    queryFn: () => api.get<Paged<Task>>("/api/tasks", { owner, due: dueFilter ?? undefined }),
  });
  const all = query.data?.items ?? [];
  const tasks = kind ? all.filter((t) => t.kind === kind) : all;
  const selected = all.find((t) => t.id === selectedId) ?? null;

  function setParam(name: string, value: string | null) {
    const next = new URLSearchParams(params);
    if (value === null || value === "") next.delete(name);
    else next.set(name, value);
    setParams(next, { replace: true });
  }
  const open = (task: Task) => setParam("task", task.id);
  const toggle = (task: Task) => complete.mutate({ task, reopen: !!task.done_at });

  const ownerOptions = [
    { value: "me", label: "Me" },
    { value: "all", label: "Team" },
    ...team.filter((u) => u.id !== me.id && u.is_active).map((u) => ({ value: u.id, label: u.full_name })),
  ];
  const quickAssignee = owner !== "me" && owner !== "all" ? owner : null;

  const list = (
    <div className="flex min-w-0 flex-col gap-4">
      <QuickAdd tz={tz} assigneeId={quickAssignee} />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Owner" className="w-40">
          {(c) => <Select {...c} value={owner} options={ownerOptions} onChange={(e) => setParam("owner", e.target.value === "me" ? null : e.target.value)} />}
        </Field>
        <Field label="Kind" className="w-40">
          {(c) => (
            <Select
              {...c}
              value={kind ?? ""}
              options={[{ value: "", label: "All kinds" }, ...KINDS.map((k) => ({ value: k, label: TASK_KIND_LABELS[k] }))]}
              onChange={(e) => setParam("kind", e.target.value || null)}
            />
          )}
        </Field>
        {dueFilter && (
          <p className="flex min-h-9 items-center gap-2 text-sm text-ink-2">
            Showing {GROUPS.find((g) => g.bucket === dueFilter)?.label.toLowerCase()} only.
            <Button size="sm" variant="ghost" onClick={() => setParam("due", null)}>
              Show all
            </Button>
          </p>
        )}
      </div>
      {query.isPending ? (
        showSkeleton && <Skeleton lines={6} />
      ) : query.isError ? (
        <EmptyState title="Couldn't load tasks." body="Check your connection and try again." action={<Button onClick={() => void query.refetch()}>Try again</Button>} />
      ) : tasks.length === 0 ? (
        <EmptyState title="No tasks here. Add one above." />
      ) : (
        GROUPS.map(({ bucket, label }) => {
          const items = tasks.filter((t) => (t.done_at ? "done" : t.bucket) === bucket);
          if (!items.length) return null;
          return (
            <section key={bucket} aria-labelledby={`group-${bucket}`} className="flex flex-col gap-2">
              <h2 id={`group-${bucket}`} className={cn("text-xs font-semibold", bucket === "overdue" ? "text-danger" : "text-ink-3")}>
                {label} <span className="num">{items.length}</span>
              </h2>
              <ul className="rounded-card border border-line bg-surface">
                {items.map((t) => (
                  <TaskRow key={t.id} task={t} tz={tz} selected={pane && t.id === selectedId} showOwner={owner !== "me"} onOpen={open} onToggle={toggle} />
                ))}
              </ul>
            </section>
          );
        })
      )}
    </div>
  );

  const counts = GROUPS.map((g) => ({ ...g, n: tasks.filter((t) => (t.done_at ? "done" : t.bucket) === g.bucket).length }));
  const sidePane = (
    <aside data-third-column={week || undefined} aria-label="Task detail" className="flex min-w-0 flex-col gap-6 border-line xl:sticky xl:top-0 xl:max-h-dvh xl:overflow-y-auto">
      {selected ? (
        <>
          <section aria-labelledby="pane-task" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
            <h2 id="pane-task" className="text-xs font-semibold text-ink-3">
              Task
            </h2>
            <TaskEditor key={selected.id} task={selected} onDone={() => setParam("task", null)} />
          </section>
          {selected.lead_id && (
            <section aria-label="Lead" className="rounded-card border border-line bg-surface p-4">
              <LeadPreview leadId={selected.lead_id} />
            </section>
          )}
        </>
      ) : (
        <section aria-labelledby="pane-summary" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
          <h2 id="pane-summary" className="text-xs font-semibold text-ink-3">
            At a glance
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {counts.map((c) => (
              <div key={c.bucket} className="flex items-baseline justify-between gap-2 border-b border-line pb-1">
                <dt className={cn("text-sm", c.bucket === "overdue" && c.n > 0 ? "text-danger" : "text-ink-2")}>{c.label}</dt>
                <dd className="num text-base font-semibold text-ink">{c.n}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm text-ink-3">Pick a task to edit it here and see its lead.</p>
        </section>
      )}
    </aside>
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-xl text-ink">Tasks</h1>
        <Button variant="secondary" size="sm" className="ml-auto" onClick={() => setParam("new", "1")}>
          New task
        </Button>
      </header>
      <div
        className={cn(
          "grid min-w-0 flex-1 items-start gap-6",
          pane && !week && "grid-cols-[minmax(0,1fr)_360px]",
          week && "grid-cols-[minmax(0,1fr)_minmax(0,1fr)_360px]",
        )}
      >
        {list}
        {week && <WeekStrip tasks={all} tz={tz} selectedId={selectedId} onOpen={open} />}
        {pane && sidePane}
      </div>
      <TaskSheet open={!pane && !!selected} onOpenChange={(o) => !o && setParam("task", null)} task={selected} />
      <TaskSheet open={creating} onOpenChange={(o) => !o && setParam("new", null)} task={null} />
    </div>
  );
}
