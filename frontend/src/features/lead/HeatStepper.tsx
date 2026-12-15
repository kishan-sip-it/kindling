// The heat stepper in the lead header (spec §7.7): Spark → Ablaze as four
// segments filled up to the current stage, click one to move there; Lost is
// a separate button.
import { STAGES, getStage, stageLabel, stageTooltip } from "../../lib/stages";
import type { StageKey, StageLabelMode } from "../../lib/types";
import { cn } from "../../ui/cn";
import { StageIcon } from "../../ui/StagePill";

export function HeatStepper({
  stage,
  mode,
  disabled,
  onPick,
  className,
}: {
  stage: StageKey;
  mode: StageLabelMode;
  disabled?: boolean;
  onPick: (status: StageKey) => void;
  className?: string;
}) {
  const current = getStage(stage);
  const open = STAGES.filter((s) => s.key !== "lost");
  const lost = getStage("lost");
  return (
    <div role="group" aria-label="Stage" className={cn("flex flex-wrap items-stretch gap-2", className)}>
      <div className="flex min-w-0 flex-1 gap-1">
        {open.map((s) => {
          const here = s.key === stage;
          const filled = !current.dashed && s.heat <= current.heat;
          return (
            <button
              key={s.key}
              type="button"
              aria-pressed={here}
              title={stageTooltip(s.key)}
              disabled={disabled}
              onClick={() => onPick(s.key)}
              className={cn(
                "group flex min-h-[44px] min-w-0 flex-1 flex-col justify-center gap-1 rounded-ctl px-2 text-left text-xs md:min-h-10",
                "hover:bg-sunken disabled:cursor-not-allowed disabled:hover:bg-transparent",
                here ? "font-semibold text-ink" : "text-ink-2",
              )}
            >
              <span
                aria-hidden
                className={cn("h-1.5 w-full rounded-full", filled ? "" : "bg-line")}
                style={filled ? { backgroundColor: s.dot } : undefined}
              />
              <span className="flex items-center gap-1 truncate">
                {here && <StageIcon stage={s.key} />}
                {stageLabel(s.key, mode)}
              </span>
            </button>
          );
        })}
      </div>
      <button
        type="button"
        aria-pressed={stage === "lost"}
        title={stageTooltip("lost")}
        disabled={disabled}
        onClick={() => onPick("lost")}
        className={cn(
          "inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-ctl border border-dashed px-3 text-xs md:min-h-10",
          "disabled:cursor-not-allowed",
          stage === "lost" ? "font-semibold" : "text-ink-2 hover:bg-sunken",
        )}
        style={stage === "lost" ? { backgroundColor: lost.bg, color: lost.fg, borderColor: lost.dot } : { borderColor: lost.dot }}
      >
        <StageIcon stage="lost" />
        {stage === "lost" ? stageLabel("lost", mode) : "Mark as lost"}
      </button>
    </div>
  );
}
