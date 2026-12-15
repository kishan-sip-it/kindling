// Four KPI tiles, each a link to the list behind its number (spec §7.4).
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { TodayKpis } from "../../lib/types";
import { cn } from "../../ui/cn";
import { Money } from "../../ui/Money";

export interface KpiLinks {
  open: string;
  newThisWeek: string;
  won: string;
  overdue: string;
}

function Tile({ to, label, children, hint }: { to: string; label: string; children: ReactNode; hint?: string }) {
  return (
    <Link
      to={to}
      className="group flex min-w-0 flex-col gap-1 rounded-card border border-line bg-surface p-4 transition-colors hover:border-ink-3 max-md:p-3"
    >
      <span className="text-sm text-ink-2 group-hover:text-ink">{label}</span>
      <span className="font-display num truncate text-lg leading-tight sm:text-xl">{children}</span>
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </Link>
  );
}

export function KpiStrip({ kpis, links, className }: { kpis: TodayKpis; links: KpiLinks; className?: string }) {
  const overdue = kpis.overdue_tasks;
  return (
    <div className={cn("grid grid-cols-2 gap-3 xl:grid-cols-4 2xl:gap-4", className)}>
      <Tile to={links.open} label="Open pipeline">
        <Money amount={kpis.open_pipeline_value ?? 0} currency={kpis.currency} className="text-ink" />
      </Tile>
      <Tile to={links.newThisWeek} label="New this week">
        <span className="text-ink">{kpis.new_this_week}</span>
      </Tile>
      <Tile to={links.won} label="Won this month">
        <Money amount={kpis.won_this_month_value ?? 0} currency={kpis.currency} className="text-ink" />
      </Tile>
      <Tile to={links.overdue} label="Overdue tasks">
        <span className={overdue > 0 ? "text-ember" : "text-ink"}>{overdue}</span>
      </Tile>
    </div>
  );
}
