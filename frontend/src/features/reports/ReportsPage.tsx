// Reports `/reports` (spec §7.9). Range and owner live in the URL; every
// block reads one GET /api/reports/* endpoint, draws hand-made SVG bars and
// has "Show table". Every bar and cell links to the filtered Leads list.
// 390: stacked. ≥1280: 2 columns, reps full width. ≥1600: 3 columns, reps
// spanning 2 with lost reasons beside, aging across the bottom.
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../lib/api";
import { addDays, localDateKey } from "../../lib/dates";
import { formatMoney } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import { stageLabel } from "../../lib/stages";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { EmptyState } from "../../ui/EmptyState";
import { Skeleton, useDelayed } from "../../ui/Skeleton";
import { sourceLabel, useTeam } from "../leads/NewLeadDialog";
import { AgingGrid, bucketLabel } from "./AgingGrid";
import { BarList } from "./BarList";
import { DataTable } from "./DataTable";
import { FunnelChart } from "./FunnelChart";
import { MonthBars, monthLabel } from "./MonthBars";
import { RangePicker, rangeDates, type RangeKey } from "./RangePicker";
import type { AgingRow, FunnelRow, LostReasonRow, MonthRow, RepRow, ReportName, SourceRow, Summary } from "./reportTypes";

const RANGES = new Set<RangeKey>(["this_month", "last_30", "this_quarter", "custom"]);
const DASH = "—";

export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return DASH;
  const m = Math.round(minutes);
  if (m < 60) return `${m}m`;
  if (m < 1440) return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
  const h = Math.round(m / 60);
  return h % 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h / 24}d`;
}

const percent = (rate: number | null | undefined) => (rate === null || rate === undefined ? DASH : `${Math.round(rate * 100)}%`);
const leadsHref = (filter: string) => `/leads${filter ? `?${filter}` : ""}`;

function useReport<T>(name: ReportName, params: { from: string; to: string; owner?: string }) {
  return useQuery({
    queryKey: qk.report(name, params),
    queryFn: () => api.get<T>(`/api/reports/${name}`, params),
  });
}

function Block({
  id,
  title,
  className,
  loading,
  chart,
  table,
  third,
}: {
  id: string;
  title: string;
  className?: string;
  loading: boolean;
  chart: ReactNode;
  table: ReactNode;
  /** Marks a block in the third grid column at >=1600 (E2E layout check). */
  third?: boolean;
}) {
  const [showTable, setShowTable] = useState(false);
  const delayed = useDelayed();
  return (
    <section data-third-column={third || undefined} aria-labelledby={`${id}-title`} className={cn("flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface p-4", className)}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={`${id}-title`} className="text-md font-semibold text-ink">
          {title}
        </h2>
        <Button size="sm" variant="ghost" aria-pressed={showTable} onClick={() => setShowTable((v) => !v)}>
          {showTable ? "Show chart" : "Show table"}
        </Button>
      </div>
      {loading ? delayed && <Skeleton lines={4} /> : showTable ? table : chart}
    </section>
  );
}

function Kpi({ label, value, href, hint }: { label: string; value: string; href: string; hint?: string }) {
  return (
    <Link to={href} className="flex min-w-0 flex-col gap-1 rounded-card border border-line bg-surface p-4 hover:border-ember">
      <span className="text-sm text-ink-2">{label}</span>
      <span className="num font-display text-lg text-ink">{value}</span>
      {hint && <span className="text-xs text-ink-3">{hint}</span>}
    </Link>
  );
}

export function ReportsPage() {
  const me = useSignedInMe();
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  const currency = me.workspace.settings.currency ?? "INR";
  const [params, setParams] = useSearchParams();
  const today = localDateKey(new Date(), me.timezone);
  const rawRange = params.get("range") as RangeKey | null;
  const range: RangeKey = rawRange && RANGES.has(rawRange) ? rawRange : "this_month";
  const { from, to } = rangeDates(range, today, { from: params.get("from"), to: params.get("to") });
  const owner = params.get("owner") ?? "";
  const q = { from, to, ...(owner ? { owner } : {}) };
  const { data: team = [] } = useTeam();

  const summary = useReport<Summary>("summary", q);
  const funnel = useReport<FunnelRow[]>("funnel", q);
  const sources = useReport<SourceRow[]>("sources", q);
  const reps = useReport<RepRow[]>("reps", q);
  const months = useReport<MonthRow[]>("won-by-month", q);
  const aging = useReport<AgingRow[]>("aging", q);
  const lost = useReport<LostReasonRow[]>("lost-reasons", q);

  function update(next: Record<string, string | null>) {
    const out = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === "") out.delete(key);
      else out.set(key, value);
    }
    setParams(out, { replace: true });
  }

  const ownerOptions = [
    { value: "", label: "Everyone" },
    { value: "me", label: "Me" },
    { value: "none", label: "Unassigned" },
    ...team.filter((u) => u.id !== me.id).map((u) => ({ value: u.id, label: u.is_active ? u.full_name : `${u.full_name} (deactivated)` })),
  ];

  const s = summary.data;
  const empty = !!s && !!funnel.data && (funnel.data[0]?.count ?? 0) === 0 && s.won + s.lost === 0;
  const money = (v: string | number | null) => formatMoney(v, s?.currency ?? currency);

  return (
    <div className="flex flex-col gap-4 md:gap-6">
      <header className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
        <h1 className="font-display text-xl text-ink">Reports</h1>
        <RangePicker range={range} from={from} to={to} owner={owner} ownerOptions={ownerOptions} onChange={update} />
      </header>

      {s && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <Kpi label="Open pipeline" value={money(s.open_pipeline_value)} href={leadsHref(s.filters.open_pipeline_value)} />
          <Kpi label="Won value" value={money(s.won_value)} href={leadsHref(s.filters.won_value)} hint={`${s.won} won in range`} />
          <Kpi label="Win rate" value={percent(s.win_rate)} href={leadsHref(s.filters.win_rate)} hint={`${s.won} won · ${s.lost} lost`} />
          <Kpi label="Median first response" value={formatMinutes(s.median_first_response_minutes)} href={leadsHref(s.filters.median_first_response_minutes)} />
          <Kpi
            label="Within SLA"
            value={s.within_sla_pct === null ? DASH : `${Math.round(s.within_sla_pct)}%`}
            href={leadsHref(s.filters.within_sla_pct)}
          />
        </div>
      )}

      {empty ? (
        <EmptyState
          title="Not enough data in this range yet."
          action={
            <Button variant="primary" onClick={() => update({ range: "custom", from: addDays(today, -364), to: today })}>
              Pick a longer range
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:gap-6 xl:grid-cols-2 2xl:grid-cols-3">
          <Block
            id="funnel"
            title="Funnel"
            loading={!funnel.data}
            chart={<FunnelChart rows={funnel.data ?? []} mode={mode} />}
            table={
              <DataTable
                label="Funnel"
                rows={funnel.data ?? []}
                rowKey={(r) => r.status}
                columns={[
                  { key: "stage", label: "Stage", render: (r) => stageLabel(r.status, mode), href: (r) => leadsHref(r.filter) },
                  { key: "count", label: "Leads", numeric: true, render: (r) => r.count },
                  { key: "dropped", label: "Dropped", numeric: true, render: (r) => r.dropped ?? DASH },
                  { key: "value", label: "Value", numeric: true, render: (r) => money(r.value) },
                ]}
              />
            }
          />
          <Block
            id="won-by-month"
            title="Won by month"
            loading={!months.data}
            chart={<MonthBars rows={months.data ?? []} currency={currency} />}
            table={
              <DataTable
                label="Won by month"
                rows={months.data ?? []}
                rowKey={(r) => r.month}
                columns={[
                  { key: "month", label: "Month", render: (r) => monthLabel(r.month, "long"), href: (r) => leadsHref(r.filter) },
                  { key: "count", label: "Won", numeric: true, render: (r) => r.count },
                  { key: "value", label: "Value", numeric: true, render: (r) => money(r.value) },
                ]}
              />
            }
          />
          <Block
            id="sources"
            third
            title="Sources"
            loading={!sources.data}
            chart={
              <BarList
                label="Leads by source"
                items={(sources.data ?? []).map((r) => ({
                  key: r.source ?? "none",
                  label: r.source ? sourceLabel(r.source) : "No source",
                  value: r.leads,
                  display: `${r.leads} leads`,
                  detail: `${percent(r.win_rate)} won`,
                  href: leadsHref(r.filter),
                }))}
              />
            }
            table={
              <DataTable
                label="Sources"
                rows={sources.data ?? []}
                rowKey={(r) => r.source ?? "none"}
                columns={[
                  { key: "source", label: "Source", render: (r) => (r.source ? sourceLabel(r.source) : "No source"), href: (r) => leadsHref(r.filter) },
                  { key: "leads", label: "Leads", numeric: true, render: (r) => r.leads },
                  { key: "rate", label: "Win rate", numeric: true, render: (r) => percent(r.win_rate) },
                  { key: "value", label: "Won value", numeric: true, render: (r) => money(r.won_value) },
                  { key: "median", label: "Median response", numeric: true, render: (r) => formatMinutes(r.median_response_minutes) },
                ]}
              />
            }
          />
          <Block
            id="aging"
            title="Aging"
            className="2xl:order-last 2xl:col-span-3"
            loading={!aging.data}
            chart={<AgingGrid rows={aging.data ?? []} mode={mode} />}
            table={
              <DataTable
                label="Aging"
                rows={aging.data ?? []}
                rowKey={(r) => r.status}
                columns={[
                  { key: "stage", label: "Stage", render: (r) => stageLabel(r.status, mode), href: (r) => leadsHref(r.filter) },
                  ...(aging.data?.[0]?.cells ?? []).map((cell, i) => ({
                    key: cell.bucket,
                    label: bucketLabel(cell.bucket),
                    numeric: true,
                    render: (r: AgingRow) => r.cells[i]?.count ?? 0,
                    href: (r: AgingRow) => (r.cells[i] ? leadsHref(r.cells[i].filter) : null),
                  })),
                  { key: "value", label: "Value", numeric: true, render: (r) => money(r.value) },
                ]}
              />
            }
          />
          <Block
            id="reps"
            title="Reps"
            className="xl:col-span-2"
            loading={!reps.data}
            chart={
              <BarList
                label="Open pipeline by rep"
                items={(reps.data ?? []).map((r) => ({
                  key: r.user_id,
                  label: r.is_me ? `${r.full_name} (you)` : r.full_name,
                  value: Number(r.open_value) || 0,
                  display: money(r.open_value),
                  detail: `${r.open} open · ${r.won} won · ${r.overdue_tasks} overdue`,
                  href: leadsHref(r.filter),
                  highlight: r.is_me,
                }))}
              />
            }
            table={
              <DataTable
                label="Reps"
                rows={reps.data ?? []}
                rowKey={(r) => r.user_id}
                highlight={(r) => r.is_me}
                columns={[
                  { key: "name", label: "Person", render: (r) => (r.is_me ? `${r.full_name} (you)` : r.full_name), href: (r) => leadsHref(r.filter) },
                  { key: "open", label: "Open", numeric: true, render: (r) => r.open },
                  { key: "won", label: "Won", numeric: true, render: (r) => r.won },
                  { key: "value", label: "Won value", numeric: true, render: (r) => money(r.won_value) },
                  { key: "overdue", label: "Overdue tasks", numeric: true, render: (r) => r.overdue_tasks },
                  { key: "median", label: "Median response", numeric: true, render: (r) => formatMinutes(r.median_response_minutes) },
                ]}
              />
            }
          />
          <Block
            id="lost-reasons"
            title="Lost reasons"
            className="xl:col-span-2 2xl:col-span-1"
            loading={!lost.data}
            chart={
              (lost.data ?? []).length === 0 ? (
                <p className="text-sm text-ink-2">No leads lost in this range.</p>
              ) : (
                <BarList
                  label="Lost reasons"
                  items={(lost.data ?? []).map((r) => ({
                    key: r.reason ?? "none",
                    label: r.reason ?? "No reason given",
                    value: r.count,
                    display: `${r.count} lost`,
                    href: leadsHref(r.filter),
                  }))}
                />
              )
            }
            table={
              <DataTable
                label="Lost reasons"
                rows={lost.data ?? []}
                rowKey={(r) => r.reason ?? "none"}
                columns={[
                  { key: "reason", label: "Reason", render: (r) => r.reason ?? "No reason given", href: (r) => leadsHref(r.filter) },
                  { key: "count", label: "Lost", numeric: true, render: (r) => r.count },
                  { key: "value", label: "Value", numeric: true, render: (r) => money(r.value) },
                ]}
              />
            }
          />
        </div>
      )}
    </div>
  );
}
