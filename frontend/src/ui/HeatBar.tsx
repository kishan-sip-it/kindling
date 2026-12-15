import { STAGES, getStage, stageTooltip } from "../lib/stages";
import type { StageKey } from "../lib/types";
import { cn } from "./cn";

/** Four segments filled 1–4 for new→won in the stage dot colours; lost shows
 *  none filled with a dashed outline (spec §9). */
export function HeatBar({ stage, className }: { stage: StageKey; className?: string }) {
  const s = getStage(stage);
  const open = STAGES.filter((x) => x.heat > 0);
  return (
    <span role="img" aria-label={`Heat: ${stageTooltip(stage)}`} className={cn("inline-flex items-center gap-0.5", className)}>
      {open.map((seg) => {
        const filled = seg.heat <= s.heat;
        return (
          <span
            key={seg.key}
            className={cn("h-1.5 w-3 rounded-full", s.dashed ? "border border-dashed" : filled ? "" : "bg-line")}
            style={s.dashed ? { borderColor: s.dot } : filled ? { backgroundColor: seg.dot } : undefined}
          />
        );
      })}
    </span>
  );
}
