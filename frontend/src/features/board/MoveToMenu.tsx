// "Move to…" on every board card (spec §7.6): a dropdown at ≥768, a bottom
// sheet on phones (no touch drag there). The lead page's mobile "Stage"
// button reuses the sheet.
import { ArrowRightLeft, Check } from "lucide-react";
import { useState } from "react";
import { STAGES, stageLabel, stageTooltip } from "../../lib/stages";
import type { Lead, StageKey, StageLabelMode } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { IconButton } from "../../ui/IconButton";
import { Menu } from "../../ui/Menu";
import { Sheet } from "../../ui/Sheet";
import { StageIcon } from "../../ui/StagePill";

export function MoveToSheet({
  open,
  onOpenChange,
  lead,
  mode,
  onMove,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lead: Pick<Lead, "name" | "status">;
  mode: StageLabelMode;
  onMove: (status: StageKey) => void;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Move ${lead.name} to…`} side="bottom">
      <ul className="flex flex-col gap-1">
        {STAGES.map((s) => {
          const current = s.key === lead.status;
          return (
            <li key={s.key}>
              <button
                type="button"
                disabled={current}
                aria-current={current ? "true" : undefined}
                title={stageTooltip(s.key)}
                onClick={() => {
                  onOpenChange(false);
                  onMove(s.key);
                }}
                className={cn(
                  "flex min-h-[48px] w-full items-center gap-3 rounded-ctl px-3 text-left text-base",
                  current ? "bg-sunken font-semibold text-ink" : "text-ink hover:bg-sunken",
                )}
              >
                <StageIcon stage={s.key} />
                <span className="flex-1">{stageLabel(s.key, mode)}</span>
                {current && <Check aria-hidden className="size-4 text-ink-3" strokeWidth={1.75} />}
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

export function MoveToMenu({
  lead,
  mode,
  onMove,
  sheet = false,
}: {
  lead: Pick<Lead, "name" | "status">;
  mode: StageLabelMode;
  onMove: (status: StageKey) => void;
  /** Phones: a bottom sheet instead of a dropdown. */
  sheet?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const label = `Move ${lead.name} to…`;
  const icon = <ArrowRightLeft aria-hidden className="size-4" strokeWidth={1.75} />;
  if (sheet) {
    return (
      <>
        <Button size="sm" variant="ghost" icon={icon} aria-label={label} onClick={() => setOpen(true)} className="px-2">
          Move
        </Button>
        <MoveToSheet open={open} onOpenChange={setOpen} lead={lead} mode={mode} onMove={onMove} />
      </>
    );
  }
  return (
    <Menu
      label={label}
      align="end"
      items={STAGES.filter((s) => s.key !== lead.status).map((s) => ({
        label: stageLabel(s.key, mode),
        icon: <StageIcon stage={s.key} />,
        onSelect: () => onMove(s.key),
      }))}
      trigger={<IconButton label={label} icon={icon} className="md:size-8" />}
    />
  );
}
