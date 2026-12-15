// The right pane when no row is picked (spec §7.5, ≥1600): count and value
// per stage as bars, and the source split, for the current filter.
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { formatMoneyShort } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import { getStage, stageLabel } from "../../lib/stages";
import type { LeadFilters, PipelineColumn } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { leadFiltersToParams } from "../../lib/useUrlFilters";
import { Money } from "../../ui/Money";
import { Skeleton } from "../../ui/Skeleton";
import { filtersToQuery, viewFilters } from "./listing";
import { sourceLabel } from "./NewLeadDialog";

export function FilterSummary({ filters, total }: { filters: LeadFilters; total: number | undefined }) {
  const me = useSignedInMe();
  const currency = me.workspace.settings.currency ?? "INR";
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  const f = viewFilters({ ...filters, sort: undefined });
  const { data } = useQuery({
    queryKey: qk.pipeline(f),
    queryFn: () => api.get<PipelineColumn[]>("/api/pipeline", filtersToQuery(f)),
    staleTime: 30_000,
  });

  if (!data) return <Skeleton lines={6} className="h-6" />;

  const maxCount = Math.max(1, ...data.map((c) => c.count));
  const totalValue = data.reduce((s, c) => s + Number(c.value_sum ?? 0), 0);
  const sources = new Map<string, number>();
  let sampled = 0;
  let partial = false;
  for (const col of data) {
    if (col.items.length < col.count) partial = true;
    for (const lead of col.items) {
      const key = lead.source ?? "other";
      sources.set(key, (sources.get(key) ?? 0) + 1);
      sampled += 1;
    }
  }
  const sourceRows = [...sources.entries()].sort((a, b) => b[1] - a[1]);
  const stageLink = (status: string) => {
    const qs = leadFiltersToParams({ ...f, status: [status as PipelineColumn["status"]] }).toString();
    return `/leads?${qs}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-md font-semibold text-ink">This filter</h2>
        <p className="num mt-1 text-sm text-ink-2">
          {total ?? data.reduce((s, c) => s + c.count, 0)} leads · <Money amount={totalValue} currency={currency} />
        </p>
      </div>
      <section aria-labelledby="summary-stages">
        <h3 id="summary-stages" className="mb-2 text-sm font-semibold text-ink-2">
          By stage
        </h3>
        <ul className="flex flex-col gap-2">
          {data.map((col) => {
            const stage = getStage(col.status);
            return (
              <li key={col.status}>
                <Link to={stageLink(col.status)} className="group flex flex-col gap-1 rounded-ctl px-1 py-1 hover:bg-sunken">
                  <span className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-semibold text-ink group-hover:underline">{stageLabel(col.status, mode)}</span>
                    <span className="num text-ink-2">
                      {col.count} · {formatMoneyShort(col.value_sum, currency)}
                    </span>
                  </span>
                  <span className="h-2 overflow-hidden rounded-full bg-sunken">
                    <span
                      className="block h-full rounded-full"
                      style={{ width: `${(col.count / maxCount) * 100}%`, backgroundColor: stage.dot }}
                    />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="summary-sources">
        <h3 id="summary-sources" className="mb-2 text-sm font-semibold text-ink-2">
          By source{partial ? " (latest 50 per stage)" : ""}
        </h3>
        {sourceRows.length === 0 ? (
          <p className="text-sm text-ink-3">No leads in this filter.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {sourceRows.map(([source, n]) => (
              <li key={source} className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 text-sm">
                <span className="text-ink">{sourceLabel(source)}</span>
                <span className="num text-ink-2">{Math.round((n / Math.max(1, sampled)) * 100)}%</span>
                <span className="col-span-2 h-1.5 overflow-hidden rounded-full bg-sunken">
                  <span className="block h-full rounded-full bg-ink-3" style={{ width: `${(n / Math.max(1, sampled)) * 100}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
