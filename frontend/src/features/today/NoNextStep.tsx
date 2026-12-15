// No next step (spec §7.4): open leads without an open task.
import { formatRelative } from "../../lib/format";
import type { Lead } from "../../lib/types";
import { useCreateTask } from "../tasks/taskMutations";
import { LeadStepRow } from "./GoingCold";
import { Section, SectionEmpty } from "./Section";

export function NoNextStep({ leads, total, viewAll, className }: { leads: Lead[]; total: number; viewAll: string; className?: string }) {
  const create = useCreateTask();
  return (
    <Section title="No next step" count={total} shown={leads.length} viewAll={viewAll} className={className}>
      {leads.length ? (
        <ul>
          {leads.map((lead) => {
            const rel = formatRelative(lead.last_activity_at ?? lead.created_at);
            const detail = rel === "just now" ? "Touched just now" : rel === "—" ? "No touch yet" : `Last touch ${rel} ago`;
            return (
              <LeadStepRow
                key={lead.id}
                lead={lead}
                onCreate={create.mutate}
                detail={<span className="num">{detail}</span>}
              />
            );
          })}
        </ul>
      ) : (
        <SectionEmpty>Every open lead has a next step.</SectionEmpty>
      )}
    </Section>
  );
}
