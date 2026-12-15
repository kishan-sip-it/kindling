// A small, static board built from the real stage components (spec §7.1, §7.3).
// The landing hero and the sign-in panel show it; nothing here talks to the API.
import { stageLabel } from "../../lib/stages";
import type { StageKey } from "../../lib/types";
import { Avatar } from "../../ui/Avatar";
import { cn } from "../../ui/cn";
import { CoolingEmber } from "../../ui/CoolingEmber";
import { HeatBar } from "../../ui/HeatBar";
import { Money } from "../../ui/Money";
import { StagePill } from "../../ui/StagePill";

export interface SampleLead {
  name: string;
  company: string;
  value: number;
  owner: string | null;
  next: string;
  overdue?: boolean;
  /** Days since the last touch (drives the cooling ember). */
  idle: number;
}

// Fixed "now", so the sample never changes between renders or tests.
const NOW = new Date("2026-03-10T06:30:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

export const SAMPLE_BOARD: Record<StageKey, SampleLead[]> = {
  new: [
    { name: "Priya Sharma", company: "Sunrise Rooftops", value: 240000, owner: null, next: "Claim and call", idle: 0 },
    { name: "Kabir Khan", company: "Khan Textiles", value: 85000, owner: "Riya Sharma", next: "Call · Today", idle: 1 },
    { name: "Meera Iyer", company: "Coastal Cold Storage", value: 450000, owner: "Arjun Mehta", next: "Email · Tomorrow", idle: 2 },
  ],
  contacted: [
    { name: "Rohan Gupta", company: "Gupta Dairy", value: 120000, owner: "Riya Sharma", next: "Overdue 2d", overdue: true, idle: 5 },
    { name: "Ananya Das", company: "Das Hardware", value: 310000, owner: "Asha Rao", next: "Site visit · Thu", idle: 1 },
  ],
  qualified: [
    { name: "Vikram Singh", company: "Singh Logistics", value: 680000, owner: "Arjun Mehta", next: "Send quote · Today", idle: 3 },
    { name: "Neha Joshi", company: "Joshi Clinics", value: 195000, owner: "Asha Rao", next: "No next step", overdue: true, idle: 9 },
  ],
  won: [{ name: "Farah Ali", company: "Ali Hotels", value: 1200000, owner: "Riya Sharma", next: "Handover call · Mon", idle: 0 }],
  lost: [{ name: "Suresh Nair", company: "Nair Exports", value: 75000, owner: "Arjun Mehta", next: "Went with a cheaper quote", idle: 12 }],
};

export function SampleCard({ lead, stage, className }: { lead: SampleLead; stage: StageKey; className?: string }) {
  return (
    <div
      className={cn("flex flex-col gap-2 rounded-card border border-line bg-surface p-3", className)}
      style={{ borderLeftWidth: 4, borderLeftColor: `var(--stage-${stage}-dot)` }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-display truncate text-md leading-tight text-ink">{lead.name}</p>
          <p className="truncate text-sm text-ink-3">{lead.company}</p>
        </div>
        <CoolingEmber lastTouchAt={daysAgo(lead.idle)} staleDays={7} now={NOW} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <Money amount={lead.value} currency="INR" className="text-base font-semibold text-ink" />
        <HeatBar stage={stage} />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className={cn("truncate text-xs", lead.overdue ? "font-semibold text-ember" : "text-ink-2")}>{lead.next}</span>
        <Avatar name={lead.owner} size="sm" />
      </div>
    </div>
  );
}

function Column({ stage, leads, limit }: { stage: StageKey; leads: SampleLead[]; limit: number }) {
  const sum = leads.reduce((acc, l) => acc + l.value, 0);
  return (
    <div className="flex w-60 shrink-0 flex-col gap-2 rounded-card border border-line bg-sunken p-2 xl:w-64">
      <div className="flex items-center justify-between gap-2 px-1 pt-1">
        <StagePill stage={stage} />
        <span className="num text-xs text-ink-3">
          {leads.length} · <Money amount={sum} currency="INR" />
        </span>
      </div>
      {leads.slice(0, limit).map((lead) => (
        <SampleCard key={lead.name} lead={lead} stage={stage} />
      ))}
    </div>
  );
}

const HERO_STAGES: StageKey[] = ["new", "contacted", "qualified", "won", "lost"];
const COMPACT_STAGES: StageKey[] = ["new", "contacted", "qualified", "won"];

/** `hero`: all five stages, cropped at the right edge of its column.
 *  `compact`: four stages, two cards each, for the sign-in panel. */
export function MiniBoard({ variant = "hero", className }: { variant?: "hero" | "compact"; className?: string }) {
  const stages = variant === "hero" ? HERO_STAGES : COMPACT_STAGES;
  const limit = variant === "hero" ? 3 : 2;
  return (
    <figure className={cn("relative m-0 overflow-hidden", className)}>
      <figcaption className="sr-only">
        A sample board with leads in {stages.map((s) => stageLabel(s)).join(", ")}.
      </figcaption>
      {/* Decorative: the caption above says what it shows. */}
      <div aria-hidden className="pointer-events-none flex select-none items-start gap-3">
        {stages.map((stage) => (
          <Column key={stage} stage={stage} leads={SAMPLE_BOARD[stage]} limit={limit} />
        ))}
      </div>
    </figure>
  );
}
