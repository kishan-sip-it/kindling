// Lead detail header (spec §7.7): name, company, heat stepper, value and
// expected close (inline edit), owner chip with "Claim lead" as the primary
// button when unassigned, and a "⋯" menu (Archive, Restore, Copy link).
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import type { LeadDetail, StageKey, StageLabelMode } from "../../lib/types";
import { Avatar } from "../../ui/Avatar";
import { Button, buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Menu } from "../../ui/Menu";
import { StagePill } from "../../ui/StagePill";
import { useArchive, useClaim } from "../leads/leadMutations";
import { parseAmount } from "../leads/NewLeadDialog";
import { HeatStepper } from "./HeatStepper";
import { InlineField } from "./InlineField";
import { useSaveLead } from "./DetailsPanel";

export function LeadMenu({ lead, canEdit }: { lead: LeadDetail; canEdit: boolean }) {
  const archive = useArchive();
  return (
    <Menu
      label={`More actions for ${lead.name}`}
      align="end"
      trigger={
        <button type="button" aria-label="More actions" className={buttonClass("ghost", "sm", "px-2")}>
          <MoreHorizontal aria-hidden className="size-5" strokeWidth={1.75} />
        </button>
      }
      items={[
        ...(canEdit
          ? [
              lead.archived_at
                ? { label: "Restore", onSelect: () => archive.mutate({ lead, restore: true }) }
                : { label: "Archive", danger: true, onSelect: () => archive.mutate({ lead }) },
            ]
          : []),
        {
          label: "Copy link",
          onSelect: () => {
            const url = `${window.location.origin}/leads/${lead.id}`;
            navigator.clipboard?.writeText(url).then(
              () => toast("Link copied"),
              () => toast.error("Couldn't copy. Copy the address bar instead."),
            );
          },
        },
      ]}
    />
  );
}

/** Value and expected close, inline-editable (header on desktop, Details on phones). */
export function DealFields({ lead, canEdit, className }: { lead: LeadDetail; canEdit: boolean; className?: string }) {
  const save = useSaveLead(lead);
  return (
    <div className={cn("grid grid-cols-2 gap-3", className)}>
      <InlineField
        label={`Value (${lead.currency || "INR"})`}
        inputMode="decimal"
        value={lead.value_amount == null ? "" : String(lead.value_amount)}
        editable={canEdit}
        validate={(v) => (parseAmount(v) === "invalid" ? "Enter an amount like 240000." : null)}
        onSave={(v) => {
          const amount = parseAmount(v);
          return save({ value_amount: amount === "invalid" ? null : amount });
        }}
      />
      <InlineField
        label="Expected close"
        type="date"
        value={lead.expected_close_date ?? ""}
        editable={canEdit}
        onSave={(v) => save({ expected_close_date: v || null })}
      />
    </div>
  );
}

export function LeadHeader({
  lead,
  mode,
  canEdit,
  onStage,
}: {
  lead: LeadDetail;
  mode: StageLabelMode;
  canEdit: boolean;
  onStage: (status: StageKey) => void;
}) {
  const claim = useClaim();
  return (
    <header className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[28px] leading-tight text-ink">{lead.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-2">
            {lead.company && <span>{lead.company}</span>}
            <StagePill stage={lead.status} mode={mode} />
            {lead.archived_at && <span className="rounded-full border border-line px-2 text-xs">Archived</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {lead.owner ? (
            <span className="inline-flex items-center gap-2 rounded-full border border-line py-1 pl-1 pr-3 text-sm text-ink">
              <Avatar name={lead.owner.full_name} size="sm" />
              {lead.owner.full_name}
            </span>
          ) : (
            <Button variant="primary" onClick={() => claim.mutate({ lead })}>
              Claim lead
            </Button>
          )}
          <LeadMenu lead={lead} canEdit={canEdit} />
        </div>
      </div>
      <HeatStepper stage={lead.status} mode={mode} disabled={!canEdit} onPick={onStage} />
      <DealFields lead={lead} canEdit={canEdit} className="max-w-[520px]" />
    </header>
  );
}
