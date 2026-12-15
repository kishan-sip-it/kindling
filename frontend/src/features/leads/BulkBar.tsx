// "{n} selected · Assign · Stage · Tag · Archive · Export" (spec §7.5). One
// POST /api/leads/bulk per action; Undo puts each lead back to its own old
// owner and stage (action "restore" with the response's `previous`).
import { Archive, Download, Tag as TagIcon, UserRound, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { STAGES, stageLabel } from "../../lib/stages";
import type { LeadFilters, StageKey } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { IconButton } from "../../ui/IconButton";
import { Menu, type MenuEntry } from "../../ui/Menu";
import { StageDot } from "../../ui/StagePill";
import { LostReasonDialog } from "../board/LostReasonDialog";
import { useTags } from "./FilterBar";
import type { useBulk } from "./leadMutations";
import { exportHref } from "./listing";
import { useTeam } from "./NewLeadDialog";

const icon = (I: typeof Archive) => <I aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />;

interface Action {
  key: string;
  label: string;
  icon: ReactNode;
  items?: MenuEntry[];
  onClick?: () => void;
  href?: string;
  title?: string;
}

/** A phone action: icon over a short label, a full grid cell, ≥48 px tall. */
const STACKED =
  "flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-ctl px-1 text-xs font-semibold text-ink-2 transition-colors hover:bg-sunken hover:text-ink";

export function BulkBar({
  bulk,
  ids,
  filters,
  canExport,
  onClear,
  onDone,
  layout = "inline",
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
  /** "inline" (≥768) or "stacked" (the fixed bottom bar on phones). */
  layout?: "inline" | "stacked";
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

  // One list, two layouts: a single row from 768 up; below that a "stacked"
  // bar (count and Clear on top, every action in an equal-width grid under
  // it) so all five fit at 390 with no hidden horizontal scroll.
  const actions: Action[] = [
    { key: "assign", label: "Assign", icon: icon(UserRound), items: assignItems },
    { key: "stage", label: "Stage", icon: <span className="flex size-4 shrink-0 items-center justify-center"><StageDot stage="qualified" /></span>, items: stageItems },
    { key: "tag", label: "Tag", icon: icon(TagIcon), items: tagItems },
    ...(isAdmin ? [{ key: "archive", label: "Archive", icon: icon(Archive), onClick: () => run({ ids, action: "archive" }) }] : []),
    ...(canExport ? [{ key: "export", label: "Export", icon: icon(Download), href: exportHref(filters), title: "Download the current filter as CSV" }] : []),
  ];
  const stacked = layout === "stacked";
  const clear = <IconButton label="Clear selection" icon={<X aria-hidden className="size-4" strokeWidth={1.75} />} onClick={onClear} />;

  return (
    <section
      aria-label="Bulk actions"
      className={cn("rounded-card border border-line bg-surface", stacked ? "flex flex-col gap-1 p-1.5" : "flex items-center gap-1 p-1.5 pl-3", className)}
    >
      {stacked ? (
        <div className="flex items-center justify-between pl-2.5">
          <p className="num text-base font-semibold text-ink" aria-live="polite">
            {count} selected
          </p>
          {clear}
        </div>
      ) : (
        <p className="num mr-2 shrink-0 text-base font-semibold text-ink" aria-live="polite">
          {count} selected
        </p>
      )}
      <div
        className={stacked ? "grid gap-1" : "flex min-w-0 flex-1 flex-wrap items-center gap-1"}
        style={stacked ? { gridTemplateColumns: `repeat(${actions.length}, minmax(0, 1fr))` } : undefined}
      >
        {actions.map((a) => {
          const look = stacked ? STACKED : buttonClass("ghost", "sm");
          if (a.href !== undefined) {
            return (
              <a key={a.key} href={a.href} download className={look} title={a.title}>
                {a.icon}
                {a.label}
              </a>
            );
          }
          const button = (
            <button key={a.key} type="button" className={look} onClick={a.onClick}>
              {a.icon}
              {a.label}
            </button>
          );
          return a.items ? <Menu key={a.key} label={a.label} side={stacked ? "top" : "bottom"} items={a.items} trigger={button} /> : button;
        })}
      </div>
      {!stacked && clear}
      <LostReasonDialog
        open={lostOpen}
        onOpenChange={setLostOpen}
        count={count}
        onConfirm={(reason) => run({ ids, action: "status", payload: { status: "lost", lost_reason: reason } })}
      />
    </section>
  );
}
