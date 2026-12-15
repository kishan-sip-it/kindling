// Triage (spec §7.4): new unassigned leads, oldest first. Claim takes one
// (it leaves the list at once); admins can Assign… to anyone.
import { Link } from "react-router-dom";
import { formatRelative } from "../../lib/format";
import type { Lead } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Menu } from "../../ui/Menu";
import { useAssign, useClaim } from "../leads/leadMutations";
import { sourceLabel, useTeam } from "../leads/NewLeadDialog";
import { Section, SectionEmpty, rowClass } from "./Section";

export function TriageList({ leads, total, viewAll, className }: { leads: Lead[]; total: number; viewAll: string; className?: string }) {
  const me = useSignedInMe();
  const isAdmin = me.role === "admin";
  const claim = useClaim();
  const assign = useAssign();
  const team = useTeam({ enabled: isAdmin }).data ?? [];

  return (
    <Section title="Triage" count={total} shown={leads.length} viewAll={viewAll} className={className}>
      {leads.length ? (
        <ul>
          {leads.map((lead) => (
            <li key={lead.id} className={rowClass}>
              <div className="min-w-0 flex-1">
                <Link to={`/leads/${lead.id}`} className="block truncate text-base font-semibold text-ink hover:underline">
                  {lead.name}
                </Link>
                <p className="truncate text-sm text-ink-2">
                  {[lead.company, sourceLabel(lead.source)].filter(Boolean).join(" · ")}
                  <span className="num text-ink-3"> · {formatRelative(lead.created_at)}</span>
                </p>
              </div>
              {isAdmin && (
                <Menu
                  label={`Assign ${lead.name}`}
                  align="end"
                  items={team
                    .filter((u) => u.is_active)
                    .map((u) => ({ label: u.full_name, onSelect: () => assign.mutate({ lead, assignee: { id: u.id, full_name: u.full_name } }) }))}
                  trigger={
                    <Button size="sm" variant="ghost" aria-label={`Assign ${lead.name}`}>
                      Assign…
                    </Button>
                  }
                />
              )}
              <Button size="sm" variant="secondary" aria-label={`Claim ${lead.name}`} onClick={() => claim.mutate({ lead })}>
                Claim
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <SectionEmpty>Inbox zero. No new leads waiting.</SectionEmpty>
      )}
    </Section>
  );
}
