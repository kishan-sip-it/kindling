// One stage column (spec §7.6): header with stage name, heat swatch, count
// and value sum; the cards; "Load more" when the stage holds more than the
// first page. Every column is a drop target.
import { useDroppable } from "@dnd-kit/core";
import type { ReactNode } from "react";
import { formatMoneyShort } from "../../lib/format";
import { getStage, stageLabel, stageTooltip } from "../../lib/stages";
import type { PipelineColumn, StageLabelMode } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { HeatBar } from "../../ui/HeatBar";

export function ColumnHeader({ column, mode, currency }: { column: PipelineColumn; mode: StageLabelMode; currency: string }) {
  return (
    <header className="flex flex-col gap-1 px-1">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-ink" title={stageTooltip(column.status)}>
        <span className="truncate">{stageLabel(column.status, mode)}</span>
        <span className="num font-normal text-ink-3">{column.count}</span>
      </h2>
      <span className="flex items-center gap-2 text-xs text-ink-2">
        <HeatBar stage={column.status} />
        <span className="num">{formatMoneyShort(column.value_sum, currency)}</span>
      </span>
    </header>
  );
}

export function BoardColumn({
  column,
  mode,
  currency,
  children,
  onLoadMore,
  loadingMore,
  className,
  third,
}: {
  column: PipelineColumn;
  mode: StageLabelMode;
  currency: string;
  children: ReactNode;
  onLoadMore?: () => void;
  loadingMore?: boolean;
  className?: string;
  /** Marks the third full column at >=1600 (E2E layout check). */
  third?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.status });
  const stage = getStage(column.status);
  const more = column.count - column.items.length;
  return (
    <section
      ref={setNodeRef}
      data-third-column={third || undefined}
      aria-label={stageLabel(column.status, mode)}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-card border-t-2 bg-sunken p-2 transition-shadow duration-150",
        isOver && "ring-2 ring-ember ring-offset-2 ring-offset-bg",
        className,
      )}
      style={{ borderTopColor: stage.dot }}
    >
      <ColumnHeader column={column} mode={mode} currency={currency} />
      {column.items.length ? (
        <ul className="flex flex-col gap-2">{children}</ul>
      ) : (
        <p className="rounded-card border border-dashed border-line px-3 py-6 text-center text-sm text-ink-3">No leads here</p>
      )}
      {more > 0 && onLoadMore && (
        <Button size="sm" variant="ghost" onClick={onLoadMore} loading={loadingMore} className="w-full">
          Load more ({more})
        </Button>
      )}
    </section>
  );
}
