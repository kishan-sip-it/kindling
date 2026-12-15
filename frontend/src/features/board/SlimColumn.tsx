// Won and Lost at 768–1599 (spec §7.6): a 120 px column with the count, the
// value sum and the last 3 names. A click expands it; it stays a drop target.
import { useDroppable } from "@dnd-kit/core";
import { formatMoneyShort } from "../../lib/format";
import { getStage, stageLabel, stageTooltip } from "../../lib/stages";
import type { PipelineColumn, StageLabelMode } from "../../lib/types";
import { cn } from "../../ui/cn";
import { HeatBar } from "../../ui/HeatBar";

export function SlimColumn({
  column,
  mode,
  currency,
  onExpand,
}: {
  column: PipelineColumn;
  mode: StageLabelMode;
  currency: string;
  onExpand: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.status });
  const label = stageLabel(column.status, mode);
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn(
        "flex w-[120px] shrink-0 flex-col rounded-card border-t-2 bg-sunken transition-shadow duration-150",
        isOver && "ring-2 ring-ember ring-offset-2 ring-offset-bg",
      )}
      style={{ borderTopColor: getStage(column.status).dot }}
    >
      <button
        type="button"
        aria-expanded={false}
        title={stageTooltip(column.status)}
        onClick={onExpand}
        className="flex flex-1 flex-col items-start gap-2 rounded-card p-3 text-left hover:bg-sunken"
      >
        <span className="sr-only">Show all</span>{" "}
        <span className="flex w-full items-center justify-between gap-1 text-sm font-semibold text-ink">
          <span className="truncate">{label}</span>{" "}
          <span className="num font-normal text-ink-3">{column.count}</span>
        </span>
        <HeatBar stage={column.status} />
        <span className="num text-xs text-ink-2">{formatMoneyShort(column.value_sum, currency)}</span>
        {column.items.length > 0 && (
          <span className="flex w-full flex-col gap-1 border-t border-line pt-2">
            {column.items.slice(0, 3).map((lead) => (
              <span key={lead.id} className="block truncate text-xs text-ink-2" title={lead.name}>
                {lead.name}
              </span>
            ))}
          </span>
        )}
      </button>
    </section>
  );
}
