import { getStage, stageLabel, stageTooltip } from "../lib/stages";
import type { StageKey, StageLabelMode } from "../lib/types";
import { cn } from "./cn";
import { Tooltip } from "./Tooltip";

export function StageIcon({ stage, className }: { stage: StageKey; className?: string }) {
  const s = getStage(stage);
  const Icon = s.icon;
  return (
    <Icon
      aria-hidden
      strokeWidth={1.75}
      className={cn("size-3.5 shrink-0", className)}
      fill={s.iconFill > 0 ? "currentColor" : "none"}
      fillOpacity={s.iconFill}
    />
  );
}

/** Stage pill: icon + label in the stage colours; tooltip shows both names ("Spark · New"). */
export function StagePill({ stage, mode = "themed", className }: { stage: StageKey; mode?: StageLabelMode; className?: string }) {
  const s = getStage(stage);
  return (
    <Tooltip content={stageTooltip(stage)}>
      <span
        className={cn(
          "inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-xs font-semibold",
          s.dashed ? "border-dashed" : "border-transparent",
          className,
        )}
        style={{ backgroundColor: s.bg, color: s.fg, borderColor: s.dashed ? s.dot : undefined }}
      >
        <StageIcon stage={stage} />
        {stageLabel(stage, mode)}
        {/* Screen readers hear both names, like the tooltip. */}
        <span className="sr-only">{` (${stageLabel(stage, mode === "plain" ? "themed" : "plain")})`}</span>
      </span>
    </Tooltip>
  );
}

/** A small stage dot. */
export function StageDot({ stage, className }: { stage: StageKey; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-full", className)} style={{ backgroundColor: getStage(stage).dot }} />;
}
