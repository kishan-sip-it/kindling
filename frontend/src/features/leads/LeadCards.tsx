// Leads as cards, below 768 (spec §7.5): stage dot + name, value right,
// company · owner, next step (ember when overdue), heat bar. "Select" mode
// adds checkboxes.
import { Link } from "react-router-dom";
import type { Lead } from "../../lib/types";
import { cn } from "../../ui/cn";
import { HeatBar } from "../../ui/HeatBar";
import { Money } from "../../ui/Money";
import { StageDot } from "../../ui/StagePill";
import { NextStep, type SelectionProps } from "./LeadsTable";

export function LeadCards({
  leads,
  selecting,
  selected,
  onToggle,
  currency,
  tz,
}: Omit<SelectionProps, "onToggleAll"> & { leads: Lead[]; selecting: boolean; currency: string; tz: string }) {
  return (
    <ul aria-label="Leads" className="flex flex-col gap-2">
      {leads.map((lead) => {
        const checked = selected.has(lead.id);
        const meta = [lead.company, lead.owner?.full_name ?? "Unassigned"].filter(Boolean).join(" · ");
        return (
          <li
            key={lead.id}
            className={cn("flex items-stretch rounded-card border bg-surface", checked ? "border-ember" : "border-line")}
          >
            {selecting && (
              <label className="flex w-12 shrink-0 cursor-pointer items-center justify-center border-r border-line">
                <input
                  type="checkbox"
                  aria-label={`Select ${lead.name}`}
                  className="size-5 accent-[var(--ember)]"
                  checked={checked}
                  onChange={() => onToggle(lead.id, false)}
                />
              </label>
            )}
            <Link to={`/leads/${lead.id}`} className="flex min-w-0 flex-1 flex-col gap-1 p-3">
              <span className="flex items-center gap-2">
                <StageDot stage={lead.status} />
                <span className="min-w-0 flex-1 truncate font-semibold text-ink">{lead.name}</span>
                <Money amount={lead.value_amount} currency={lead.currency || currency} className="text-sm text-ink" />
              </span>
              <span className="truncate text-sm text-ink-2">{meta}</span>
              <span className="flex items-center justify-between gap-2 text-sm">
                <NextStep lead={lead} tz={tz} className="truncate" />
                <HeatBar stage={lead.status} />
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
