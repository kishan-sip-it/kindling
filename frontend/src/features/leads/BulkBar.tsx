// "{n} selected · Assign · Stage · Tag · Archive · Export" (spec §7.5). One
// POST /api/leads/bulk per action; Undo puts each lead back to its own old
// owner and stage (action "restore" with the response's `previous`).
import { Archive, Download, Tag as TagIcon, UserRound, X } from "lucide-react";
import { useState } from "react";
import { STAGES, stageLabel } from "../../lib/stages";
import type { LeadFilters, StageKey } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button, buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { IconButton } from "../../ui/IconButton";
import { Menu, type MenuEntry } from "../../ui/Menu";
import { StageDot } from "../../ui/StagePill";
import { LostReasonDialog } from "../board/LostReasonDialog";
import { useTags } from "./FilterBar";
import type { useBulk } from "./leadMutations";
import { exportHref } from "./listing";
import { useTeam } from "./NewLeadDialog";

const icon = (I: typeof Archive) => <I aria-hidden className="size-4" strokeWidth={1.75} />;

export function BulkBar({
  bulk,
  ids,
  filters,
  canExport,
  onClear,
  onDone,
  className,
}: {
  /** From useBulk() in the page, so Undo outlives this bar (it closes as soon as an action is sent). */
  bulk: ReturnType<typeof useBulk>;
  ids: string[];
  filters: LeadFilters;
  canExport: boolean;
  onClear: () => void;
  /** Called after an action was sent (clears the selection). */
  onDone: () => void;
  className?: string;
}) {
  const me = useSignedInMe();
  const isAdmin = me.role === "admin";
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  const team = useTeam().data ?? [];
  const tags = useTags().data ?? [];
  const [lostOpen, setLostOpen] = useState(false);
  const count = ids.length;

  const run = (vars: Parameters<typeof bulk.mutate>[0]) => {
    bulk.mutate(vars);
    onDone();
  };

  const assignItems: MenuEntry[] = isAdmin
    ? [
        ...team
          .filter((u) => u.is_active)
          .map((u) => ({ label: u.full_name, onSelect: () => run({ ids, action: "assign", payload: { assignee_id: u.id }, assignee: { id: u.id, full_name: u.full_name } }) })),
        "separator",
        { label: "Unassigned", onSelect: () => run({ ids, action: "assign", payload: { assignee_id: null }, assignee: null }) },
      ]
    : [{ label: "Assign to me", onSelect: () => run({ ids, action: "assign", payload: { assignee_id: me.id }, assignee: { id: me.id, full_name: me.full_name } }) }];

  const stageItems: MenuEntry[] = STAGES.map((s) => ({
    label: stageLabel(s.key, mode),
    icon: <StageDot stage={s.key} />,
    onSelect: () => (s.key === "lost" ? setLostOpen(true) : run({ ids, action: "status", payload: { status: s.key as StageKey } })),
  }));

  const tagItems: MenuEntry[] = tags.length
    ? tags.map((t) => ({ label: t.name, onSelect: () => run({ ids, action: "tag_add", payload: { tag_id: t.id }, tag: { id: t.id, name: t.name, color: t.color } }) }))
    : [{ label: "No tags yet", onSelect: () => {}, disabled: true }];

  return (
    <section aria-label="Bulk actions" className={cn("flex items-center gap-1 rounded-card border border-line bg-surface p-1.5 pl-3", className)}>
      <p className="num mr-2 shrink-0 text-base font-semibold text-ink" aria-live="polite">
        {count} selected
      </p>
      <div className="scrollbar-none flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
        <Menu label="Assign" items={assignItems} trigger={<Button size="sm" variant="ghost" icon={icon(UserRound)}>Assign</Button>} />
        <Menu label="Stage" items={stageItems} trigger={<Button size="sm" variant="ghost" icon={<StageDot stage="qualified" />}>Stage</Button>} />
        <Menu label="Tag" items={tagItems} trigger={<Button size="sm" variant="ghost" icon={icon(TagIcon)}>Tag</Button>} />
        {isAdmin && (
          <Button size="sm" variant="ghost" icon={icon(Archive)} onClick={() => run({ ids, action: "archive" })}>
            Archive
          </Button>
        )}
        {canExport && (
          <a href={exportHref(filters)} download className={buttonClass("ghost", "sm")} title="Download the current filter as CSV">
            {icon(Download)}
            Export
          </a>
        )}
      </div>
      <IconButton label="Clear selection" icon={<X aria-hidden className="size-4" strokeWidth={1.75} />} onClick={onClear} />
      <LostReasonDialog
        open={lostOpen}
        onOpenChange={setLostOpen}
        count={count}
        onConfirm={(reason) => run({ ids, action: "status", payload: { status: "lost", lost_reason: reason } })}
      />
    </section>
  );
}
