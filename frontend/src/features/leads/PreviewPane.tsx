// The 440 px right pane on Leads at ≥1600 (spec §7.5). With a row picked:
// a lead preview (header, stepper, next step, last 5 timeline items, quick
// log). Without one: a summary of the current filter. Never empty.
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { formatDue, formatRelative } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import { STAGES, stageLabel, stageTooltip } from "../../lib/stages";
import type { ActivityKind, LeadDetail, LeadFilters, StageKey, TimelineItem, TimelineResponse } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button, buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { Money } from "../../ui/Money";
import { Select } from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { StageIcon, StagePill } from "../../ui/StagePill";
import { Textarea } from "../../ui/Textarea";
import { LostReasonDialog } from "../board/LostReasonDialog";
import { localDatePlus, useCreateTask } from "../tasks/taskMutations";
import { FilterSummary } from "./FilterSummary";
import { useChangeStage, useClaim, useLogActivity } from "./leadMutations";
import { TASK_KIND_LABELS } from "./LeadsTable";

export const ACTIVITY_KIND_OPTIONS: Array<{ value: ActivityKind; label: string }> = [
  { value: "call", label: "Call" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "note", label: "Note" },
];

const KIND_VERB: Record<ActivityKind, string> = {
  call: "logged a call",
  email: "logged an email",
  meeting: "logged a meeting",
  whatsapp: "logged a WhatsApp",
  note: "added a note",
};

export function useLeadDetail(id: string | null | undefined) {
  return useQuery({
    queryKey: qk.lead(id ?? ""),
    queryFn: () => api.get<LeadDetail>(`/api/leads/${id}`),
    enabled: !!id,
  });
}

function eventText(item: Extract<TimelineItem, { type: "event" }>, mode: "themed" | "plain"): string {
  const meta = item.meta as Record<string, string | undefined>;
  switch (item.action) {
    case "status_changed":
    case "lost":
      return meta.from && meta.to ? `moved this from ${stageLabel(meta.from, mode)} to ${stageLabel(meta.to, mode)}` : "changed the stage";
    case "assigned":
      return meta.to_name ? `assigned this to ${meta.to_name}` : "assigned this";
    case "unassigned":
      return "unassigned this";
    case "created":
      return item.detail ? item.detail.toLowerCase() : "added this lead";
    case "archived":
      return "archived this";
    case "restored":
      return "restored this";
    case "updated":
      return "edited the details";
    case "task_completed":
      return item.detail ? `completed "${item.detail}"` : "completed a task";
    default:
      return item.detail ?? item.action.replace(/_/g, " ");
  }
}

function TimelineLine({ item, mode }: { item: TimelineItem; mode: "themed" | "plain" }) {
  const who = item.actor?.full_name ?? "Kindling";
  let text: string;
  let body: string | null = null;
  if (item.type === "activity") {
    text = `${who} ${KIND_VERB[item.kind]}`;
    body = item.content || null;
  } else if (item.type === "task_done") {
    text = `${who} completed "${item.title}"`;
  } else {
    text = `${who} ${eventText(item, mode)}`;
  }
  return (
    <li className="flex flex-col gap-0.5 border-l-2 border-line pl-3">
      <span className="flex items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0 text-ink-2">{text}</span>
        <span className="num shrink-0 text-xs text-ink-3">{formatRelative(item.at)}</span>
      </span>
      {body && <p className="line-clamp-3 max-w-[70ch] whitespace-pre-line text-sm text-ink">{body}</p>}
    </li>
  );
}

/** Lead preview (reused by the Tasks page). */
export function LeadPreview({ leadId, onClose }: { leadId: string; onClose?: () => void }) {
  const me = useSignedInMe();
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  const currency = me.workspace.settings.currency ?? "INR";
  const { data: lead, isError } = useLeadDetail(leadId);
  const timeline = useQuery({
    queryKey: [...qk.timeline(leadId), { limit: 5 }],
    queryFn: () => api.get<TimelineResponse>(`/api/leads/${leadId}/timeline`, { limit: 5 }),
  });
  const changeStage = useChangeStage();
  const claim = useClaim();
  const log = useLogActivity();
  const createTask = useCreateTask();
  const [lostOpen, setLostOpen] = useState(false);
  const [kind, setKind] = useState<ActivityKind>("call");
  const [content, setContent] = useState("");

  if (isError) return <p className="text-sm text-ink-2">Couldn't load this lead. It may have been deleted.</p>;
  if (!lead) return <Skeleton lines={8} className="h-6" />;

  const canEdit = me.role === "admin" || lead.assigned_to_id === me.id;
  const unassigned = !lead.assigned_to_id;

  function move(status: StageKey) {
    if (!lead || status === lead.status) return;
    if (status === "lost") setLostOpen(true);
    else changeStage.mutate({ lead, status });
  }

  function submitLog(event: FormEvent) {
    event.preventDefault();
    if (!content.trim()) return;
    log.mutate({ leadId, body: { kind, content: content.trim() }, message: `Logged on ${lead?.name}` });
    setContent("");
  }

  const next = lead.next_task ?? lead.open_tasks?.[0] ?? null;
  const due = next ? formatDue(next, me.timezone) : null;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="font-display truncate text-lg text-ink">{lead.name}</h2>
          <p className="truncate text-sm text-ink-2">{[lead.company, lead.email].filter(Boolean).join(" · ")}</p>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <StagePill stage={lead.status} mode={mode} />
            <Money amount={lead.value_amount} currency={lead.currency || currency} className="font-semibold text-ink" />
            <span className="text-ink-2">{lead.owner?.full_name ?? "Unassigned"}</span>
          </p>
        </div>
        <Link to={`/leads/${lead.id}`} className={buttonClass("secondary", "sm")}>
          Open
          <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.75} />
        </Link>
        {onClose && <IconButton label="Close preview" icon={<X aria-hidden className="size-4" strokeWidth={1.75} />} onClick={onClose} />}
      </header>

      {unassigned && (
        <Button variant="primary" onClick={() => claim.mutate({ lead })}>
          Claim lead
        </Button>
      )}

      <div role="group" aria-label="Stage" className="grid grid-cols-5 gap-1">
        {STAGES.map((s) => {
          const current = s.key === lead.status;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={current}
              title={stageTooltip(s.key)}
              disabled={!canEdit}
              onClick={() => move(s.key)}
              className={cn(
                "flex min-h-9 flex-col items-center justify-center gap-0.5 rounded-ctl border px-1 text-xs",
                current ? "border-transparent font-semibold" : "border-line text-ink-2 hover:bg-sunken",
                s.dashed && current && "border-dashed",
                "disabled:cursor-not-allowed disabled:opacity-60",
              )}
              style={current ? { backgroundColor: s.bg, color: s.fg, borderColor: s.dashed ? s.dot : undefined } : undefined}
            >
              <StageIcon stage={s.key} />
              <span className="truncate">{stageLabel(s.key, mode)}</span>
            </button>
          );
        })}
      </div>

      <section aria-labelledby="preview-next" className="rounded-card border border-line p-3">
        <h3 id="preview-next" className="text-xs font-semibold text-ink-3">
          Next step
        </h3>
        {next && due ? (
          <p className="mt-1 text-base text-ink">
            {next.title}
            <span className={cn("ml-2 text-sm", due.overdue ? "font-semibold text-ember" : "text-ink-2")}>
              {TASK_KIND_LABELS[next.kind]} · {due.text}
            </span>
          </p>
        ) : (
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="text-base text-ink-2">No next step</span>
            {canEdit && (
              <Button
                size="sm"
                onClick={() =>
                  createTask.mutate({
                    title: `Call ${lead.name}`,
                    kind: "call",
                    due_at: localDatePlus(1, me.timezone),
                    due_has_time: false,
                    lead_id: lead.id,
                    assignee_id: lead.assigned_to_id,
                  })
                }
              >
                Call tomorrow
              </Button>
            )}
          </div>
        )}
      </section>

      <section aria-labelledby="preview-timeline">
        <h3 id="preview-timeline" className="mb-2 text-xs font-semibold text-ink-3">
          Latest activity
        </h3>
        {timeline.data ? (
          timeline.data.items.length ? (
            <ol className="flex flex-col gap-3">
              {timeline.data.items.slice(0, 5).map((item) => (
                <TimelineLine key={`${item.type}-${item.id}`} item={item} mode={mode} />
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-3">No activity yet. Log the first call to start the response clock.</p>
          )
        ) : (
          <Skeleton lines={3} />
        )}
      </section>

      {canEdit && (
        <form onSubmit={submitLog} className="flex flex-col gap-2 rounded-card border border-line p-3" aria-label="Quick log">
          <div className="grid grid-cols-[120px_1fr] gap-2">
            <Field label="Kind">
              {(c) => <Select {...c} value={kind} onChange={(e) => setKind(e.target.value as ActivityKind)} options={ACTIVITY_KIND_OPTIONS} />}
            </Field>
            <Field label="What happened?">
              {(c) => (
                <Textarea
                  {...c}
                  rows={2}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submitLog(e);
                  }}
                />
              )}
            </Field>
          </div>
          <Button type="submit" size="sm" variant="primary" className="self-end" disabled={!content.trim()} loading={log.isPending}>
            Log it
          </Button>
        </form>
      )}

      <LostReasonDialog open={lostOpen} onOpenChange={setLostOpen} onConfirm={(reason) => changeStage.mutate({ lead, status: "lost", lost_reason: reason })} />
    </div>
  );
}

export function PreviewPane({
  leadId,
  filters,
  total,
  onClose,
}: {
  leadId: string | null;
  filters: LeadFilters;
  total: number | undefined;
  onClose: () => void;
}) {
  return (
    <aside
      aria-label={leadId ? "Lead preview" : "Filter summary"}
      className="sticky top-0 flex h-dvh w-[440px] shrink-0 flex-col overflow-y-auto border-l border-line bg-surface p-6"
    >
      {leadId ? <LeadPreview key={leadId} leadId={leadId} onClose={onClose} /> : <FilterSummary filters={filters} total={total} />}
    </aside>
  );
}
