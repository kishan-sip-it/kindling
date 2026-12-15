// Going cold (spec §7.4): open leads untouched for more than stale_days,
// coldest first, each with "Add next step".
import { CalendarPlus } from "lucide-react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { Lead } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { CoolingEmber, coolingLevel, coolingText } from "../../ui/CoolingEmber";
import { Menu } from "../../ui/Menu";
import { StagePill } from "../../ui/StagePill";
import { localDatePlus, useCreateTask } from "../tasks/taskMutations";
import { Section, SectionEmpty, rowClass } from "./Section";

/** "Add next step": Call tomorrow, Email in 3 days, or pick a date on the lead. */
export function NextStepMenu({ lead, onCreate }: { lead: Lead; onCreate: ReturnType<typeof useCreateTask>["mutate"] }) {
  const me = useSignedInMe();
  const navigate = useNavigate();
  const owner = lead.assigned_to_id;
  return (
    <Menu
      label={`Add next step for ${lead.name}`}
      align="end"
      items={[
        {
          label: "Call tomorrow",
          onSelect: () =>
            onCreate({ title: `Call ${lead.name}`, kind: "call", due_at: localDatePlus(1, me.timezone), due_has_time: false, lead_id: lead.id, assignee_id: owner }),
        },
        {
          label: "Email in 3 days",
          onSelect: () =>
            onCreate({ title: `Email ${lead.name}`, kind: "email", due_at: localDatePlus(3, me.timezone), due_has_time: false, lead_id: lead.id, assignee_id: owner }),
        },
        { label: "Pick a date", onSelect: () => navigate(`/leads/${lead.id}`) },
      ]}
      trigger={
        <Button size="sm" variant="ghost" icon={<CalendarPlus aria-hidden className="size-4" strokeWidth={1.75} />} aria-label={`Add next step for ${lead.name}`}>
          <span className="max-sm:sr-only">Add next step</span>
        </Button>
      }
    />
  );
}

/** A lead row with stage, a status line and "Add next step". */
export function LeadStepRow({ lead, detail, onCreate }: { lead: Lead; detail: ReactNode; onCreate: ReturnType<typeof useCreateTask>["mutate"] }) {
  const me = useSignedInMe();
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  return (
    <li className={rowClass}>
      <div className="min-w-0 flex-1">
        <Link to={`/leads/${lead.id}`} className="block truncate text-base font-semibold text-ink hover:underline">
          {lead.name}
        </Link>
        <p className="flex min-w-0 items-center gap-2 text-sm text-ink-2">
          <StagePill stage={lead.status} mode={mode} />
          <span className="truncate">{detail}</span>
        </p>
      </div>
      <NextStepMenu lead={lead} onCreate={onCreate} />
    </li>
  );
}

export function GoingCold({ leads, total, viewAll, className }: { leads: Lead[]; total: number; viewAll: string; className?: string }) {
  const me = useSignedInMe();
  const staleDays = me.workspace.settings.stale_days ?? 7;
  const create = useCreateTask();
  return (
    <Section title="Going cold" count={total} shown={leads.length} viewAll={viewAll} className={className}>
      {leads.length ? (
        <ul>
          {leads.map((lead) => {
            const touch = lead.last_activity_at ?? lead.created_at;
            const level = coolingLevel(touch, staleDays);
            return (
              <LeadStepRow
                key={lead.id}
                lead={lead}
                onCreate={create.mutate}
                detail={
                  <span className="inline-flex items-center gap-1">
                    <CoolingEmber lastTouchAt={touch} staleDays={staleDays} />
                    {level ? coolingText(level.days) : "No touch yet"}
                  </span>
                }
              />
            );
          })}
        </ul>
      ) : (
        <SectionEmpty>Nothing is going cold.</SectionEmpty>
      )}
    </Section>
  );
}
