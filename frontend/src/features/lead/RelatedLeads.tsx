// "Related" (spec §7.7, ≥1600): leads with the same email domain or company,
// and possible duplicates. The duplicate banner shows at every width.
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import type { RelatedLead, StageLabelMode } from "../../lib/types";
import { cn } from "../../ui/cn";
import { StagePill } from "../../ui/StagePill";

const REASON: Record<RelatedLead["reason"], string> = {
  duplicate: "Possible duplicate",
  same_company: "Same company",
  same_domain: "Same email domain",
};

export function useRelated(leadId: string) {
  // Not under qk.lead(): lead patches would rewrite this array as a lead.
  return useQuery({ queryKey: ["related", leadId], queryFn: () => api.get<RelatedLead[]>(`/api/leads/${leadId}/related`) });
}

export function DuplicateBanner({ leadId, className }: { leadId: string; className?: string }) {
  const dup = useRelated(leadId).data?.find((r) => r.reason === "duplicate");
  if (!dup) return null;
  return (
    <p role="status" className={cn("rounded-card border border-ember bg-ember-soft px-3 py-2 text-sm text-ink", className)}>
      Possible duplicate of {dup.name} (same email).{" "}
      <Link to={`/leads/${dup.id}`} className="font-semibold underline">
        Open it
      </Link>
    </p>
  );
}

export function RelatedLeads({ leadId, mode, className }: { leadId: string; mode: StageLabelMode; className?: string }) {
  const { data } = useRelated(leadId);
  return (
    <section aria-labelledby="related-title" className={cn("flex flex-col gap-2", className)}>
      <h2 id="related-title" className="text-xs font-semibold text-ink-3">
        Related
      </h2>
      {data?.length ? (
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
          {data.map((r) => (
            <li key={r.id} className="flex flex-col gap-1 px-3 py-2">
              <span className="flex items-center justify-between gap-2">
                <Link to={`/leads/${r.id}`} className="truncate text-sm font-semibold text-ink hover:underline">
                  {r.name}
                </Link>
                <StagePill stage={r.status} mode={mode} />
              </span>
              <span className="text-xs text-ink-3">
                <span>{REASON[r.reason]}</span>
                {r.company && ` · ${r.company}`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-3">{data ? "No related leads." : "Looking for related leads…"}</p>
      )}
    </section>
  );
}
