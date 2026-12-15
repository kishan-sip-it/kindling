// Waiting for first response (spec §7.4): claimed leads nobody has called,
// emailed or moved yet, oldest first, with the SLA clock; Log call, Email.
import { Mail, Phone } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { WaitingLead } from "../../lib/types";
import { Button, buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { LogWhatHappened } from "./LogWhatHappened";
import { Section, SectionEmpty, rowClass } from "./Section";

function span(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours ? `${days} d ${hours} h` : `${days} d`;
  if (hours > 0) return `${hours} h ${mins} m`;
  return `${mins} m`;
}

/** "2 h 10 m left" / "Late by 40 m". */
export function slaText(slaDueAt: string | null, now: Date = new Date()): { text: string; late: boolean } | null {
  if (!slaDueAt) return null;
  const diff = new Date(slaDueAt).getTime() - now.getTime();
  if (Number.isNaN(diff)) return null;
  return diff >= 0 ? { text: `${span(diff)} left`, late: false } : { text: `Late by ${span(-diff)}`, late: true };
}

/** The current time, refreshed every `ms` (SLA countdowns). */
export function useNow(ms = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), ms);
    return () => window.clearInterval(id);
  }, [ms]);
  return now;
}

export function WaitingList({
  leads,
  total,
  viewAll,
  className,
}: {
  leads: WaitingLead[];
  total: number;
  viewAll: string;
  className?: string;
}) {
  const now = useNow();
  const [logging, setLogging] = useState<string | null>(null);

  return (
    <Section title="Waiting for first response" count={total} shown={leads.length} viewAll={viewAll} className={className}>
      {leads.length ? (
        <ul>
          {leads.map((lead) => {
            const sla = slaText(lead.sla_due_at, now);
            return (
              <li key={lead.id}>
                <div className={cn(rowClass, logging === lead.id && "border-b-0")}>
                  <div className="min-w-0 flex-1">
                    <Link to={`/leads/${lead.id}`} className="block truncate text-base font-semibold text-ink hover:underline">
                      {lead.name}
                    </Link>
                    <p className="truncate text-sm text-ink-2">
                      {lead.company && <>{lead.company} · </>}
                      {sla && <span className={cn("num", sla.late ? "font-semibold text-ember" : "text-ink-2")}>{sla.text}</span>}
                    </p>
                  </div>
                  <Button size="sm" variant="ghost" icon={<Phone aria-hidden className="size-4" strokeWidth={1.75} />} onClick={() => setLogging(logging === lead.id ? null : lead.id)} aria-label={`Log call with ${lead.name}`}>
                    <span className="max-sm:sr-only">Log call</span>
                  </Button>
                  <a href={`mailto:${lead.email}`} className={buttonClass("ghost", "sm")} aria-label={`Email ${lead.name}`}>
                    <Mail aria-hidden className="size-4" strokeWidth={1.75} />
                    <span className="max-sm:sr-only">Email</span>
                  </a>
                </div>
                {logging === lead.id && (
                  <LogWhatHappened leadId={lead.id} leadName={lead.name} title={`Log a call with ${lead.name}`} onDone={() => setLogging(null)} />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <SectionEmpty>No one is waiting on you.</SectionEmpty>
      )}
    </Section>
  );
}
