// Aging (spec §7.9): open stages × days in stage (0–2, 3–7, 8–14, 15–30, 30+).
// Darker cells hold more leads; every cell opens those leads.
import { Link } from "react-router-dom";
import { stageLabel } from "../../lib/stages";
import type { StageLabelMode } from "../../lib/types";
import type { AgingRow } from "./reportTypes";

export const bucketLabel = (bucket: string) => `${bucket.replace("-", "–")} days`;

export function AgingGrid({ rows, mode }: { rows: AgingRow[]; mode: StageLabelMode }) {
  const max = Math.max(0, ...rows.flatMap((r) => r.cells.map((c) => c.count)));
  const buckets = rows[0]?.cells.map((c) => c.bucket) ?? [];
  return (
    <div role="group" aria-label="Aging: open leads by days in their stage" className="grid grid-cols-[6.5rem_repeat(5,minmax(0,1fr))] gap-1 text-sm">
      <span />
      {buckets.map((b) => (
        <span key={b} className="truncate px-1 text-center text-xs text-ink-3">
          {bucketLabel(b)}
        </span>
      ))}
      {rows.map((row) => (
        <div key={row.status} className="contents">
          <Link to={`/leads?${row.filter}`} className="flex items-center gap-2 truncate rounded-ctl px-1 text-ink hover:bg-sunken">
            <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--stage-${row.status}-dot)` }} />
            {stageLabel(row.status, mode)}
          </Link>
          {row.cells.map((cell) => {
            const share = max > 0 ? cell.count / max : 0;
            return (
              <Link
                key={cell.bucket}
                to={`/leads?${cell.filter}`}
                aria-label={`${stageLabel(row.status, mode)}, ${bucketLabel(cell.bucket)}: ${cell.count} leads`}
                className="num flex h-11 items-center justify-center rounded-ctl border border-line hover:border-ember"
                style={{
                  background: cell.count ? `color-mix(in srgb, var(--ember) ${Math.round(12 + share * 68)}%, var(--surface))` : undefined,
                  // Ink text on every shade: white on the ember mix stays under 4.5:1 (axe color-contrast).
                  color: "var(--ink)",
                }}
              >
                {cell.count}
              </Link>
            );
          })}
        </div>
      ))}
    </div>
  );
}
