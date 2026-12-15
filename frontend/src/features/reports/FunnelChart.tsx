// Funnel (spec §7.9): the cohort created in range and how many reached each
// stage, with drop-off counts. Stage colours, each bar opens its leads.
import { Link } from "react-router-dom";
import { stageLabel } from "../../lib/stages";
import type { StageLabelMode } from "../../lib/types";
import { Bar } from "./BarList";
import type { FunnelRow } from "./reportTypes";

export function funnelLinkLabel(row: FunnelRow, mode: StageLabelMode): string {
  const dropped = row.dropped ? `, ${row.dropped} dropped` : "";
  return `${stageLabel(row.status, mode)}: ${row.count} leads${dropped}`;
}

export function FunnelChart({ rows, mode }: { rows: FunnelRow[]; mode: StageLabelMode }) {
  const max = Math.max(0, ...rows.map((r) => r.count));
  return (
    <ol aria-label={`Funnel: ${rows.map((r) => `${stageLabel(r.status, mode)} ${r.count}`).join(", ")}`} className="flex flex-col gap-1">
      {rows.map((row) => (
        <li key={row.status}>
          <Link
            to={`/leads?${row.filter}`}
            aria-label={funnelLinkLabel(row, mode)}
            className="grid grid-cols-[7rem_1fr_auto] items-center gap-3 rounded-ctl px-2 py-1.5 hover:bg-sunken"
          >
            <span className="flex items-center gap-2 text-sm text-ink">
              <span aria-hidden className="size-2 rounded-full" style={{ background: `var(--stage-${row.status}-dot)` }} />
              {stageLabel(row.status, mode)}
            </span>
            <Bar value={row.count} max={max} color={`var(--stage-${row.status}-dot)`} />
            <span className="num w-20 text-right text-sm text-ink-2">
              {row.count}
              {row.dropped ? <span className="text-ink-3"> −{row.dropped}</span> : null}
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
