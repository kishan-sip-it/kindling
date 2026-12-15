// Won by month (spec §7.9): 12 vertical ember bars of won value; each opens
// that month's won leads.
import { Link } from "react-router-dom";
import { formatMoney } from "../../lib/format";
import type { MonthRow } from "./reportTypes";

export function monthLabel(month: string, style: "short" | "long" = "short"): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString("en-IN", { month: style, year: style === "long" ? "numeric" : undefined, timeZone: "UTC" });
}

export function MonthBars({ rows, currency }: { rows: MonthRow[]; currency: string }) {
  const values = rows.map((r) => Number(r.value) || 0);
  const max = Math.max(0, ...values);
  return (
    <ol
      aria-label={`Won by month: ${rows.map((r) => `${monthLabel(r.month, "long")} ${formatMoney(r.value, currency)}`).join(", ")}`}
      className="grid h-44 grid-cols-12 items-end gap-1"
    >
      {rows.map((row, i) => {
        const pct = max > 0 ? Math.max((values[i]! / max) * 100, values[i]! > 0 ? 2 : 0) : 0;
        return (
          <li key={row.month} className="flex h-full min-w-0 flex-col">
            <Link
              to={`/leads?${row.filter}`}
              className="flex h-full flex-col items-stretch justify-end gap-1 rounded-ctl px-0.5 pb-0.5 hover:bg-sunken"
            >
              <span aria-hidden className="relative block min-h-0 w-full flex-1">
                <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 10 100">
                  <rect x="0" y={100 - pct} width="10" height={pct} rx="1" fill="var(--ember)" />
                </svg>
              </span>
              {/* Name from the screen-reader text; the short visible month is hidden from it. */}
              <span className="sr-only">{`${monthLabel(row.month, "long")}: ${row.count} won, ${formatMoney(row.value, currency)}`}</span>
              <span aria-hidden className="truncate text-center text-[11px] text-ink-3">
                {monthLabel(row.month)}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
