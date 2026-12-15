// Details panel on lead detail (spec §7.7): every field inline-editable, plus
// source, UTM, created by, first response time, lost reason and tags.
import { useQuery } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import type { LeadDetail, Tag } from "../../lib/types";
import { buttonClass } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Menu } from "../../ui/Menu";
import { TAG_DOT } from "../board/BoardCard";
import { useBulk, usePatchLead, type LeadEditable } from "../leads/leadMutations";
import { SOURCE_OPTIONS } from "../leads/NewLeadDialog";
import { InlineField } from "./InlineField";

/** Minutes or hours from created to first response, "Not yet" when none. */
function responseTime(lead: LeadDetail): string {
  if (!lead.first_response_at || !lead.created_at) return "Not yet";
  const mins = Math.max(0, Math.round((Date.parse(lead.first_response_at) - Date.parse(lead.created_at)) / 60_000));
  if (mins < 60) return `${mins} min`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h`;
  return `${Math.round(mins / 1440)} days`;
}

export function useSaveLead(lead: LeadDetail) {
  const patch = usePatchLead();
  return (changes: LeadEditable) => patch.mutateAsync({ lead, changes });
}

function ReadOnly({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 px-2">
      <dt className="text-xs font-semibold text-ink-3">{label}</dt>
      <dd className="text-base text-ink md:text-sm">{children}</dd>
    </div>
  );
}

export function TagsPanel({ lead, canEdit }: { lead: LeadDetail; canEdit: boolean }) {
  const bulk = useBulk();
  const tags = useQuery({ queryKey: qk.tags(), queryFn: () => api.get<Tag[]>("/api/tags"), enabled: canEdit });
  const have = new Set(lead.tags.map((t) => t.id));
  const choices = (tags.data ?? []).filter((t) => !have.has(t.id));
  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-2">
      <h2 id="tags-title" className="text-xs font-semibold text-ink-3">
        Tags
      </h2>
      <ul aria-label="Tags" className="flex flex-wrap gap-1.5">
        {lead.tags.map((t) => (
          <li key={t.id} className="inline-flex items-center gap-1 rounded-full border border-line py-0.5 pl-2 pr-1 text-sm text-ink">
            <span aria-hidden className="size-2 rounded-full" style={{ backgroundColor: TAG_DOT[t.color] }} />
            {t.name}
            {canEdit && (
              <button
                type="button"
                aria-label={`Remove tag ${t.name}`}
                onClick={() => bulk.mutate({ ids: [lead.id], action: "tag_remove", payload: { tag_id: t.id }, tag: t })}
                className="grid size-6 place-items-center rounded-full text-ink-3 hover:bg-sunken hover:text-ink"
              >
                <X aria-hidden className="size-3.5" strokeWidth={2} />
              </button>
            )}
          </li>
        ))}
        {!lead.tags.length && <li className="text-sm text-ink-3">No tags</li>}
      </ul>
      {canEdit && (
        <Menu
          label="Add tag"
          trigger={
            <button type="button" className={buttonClass("ghost", "sm", "self-start")}>
              <Plus aria-hidden className="size-4" strokeWidth={1.75} />
              Add tag
            </button>
          }
          items={
            choices.length
              ? choices.map((t) => ({
                  label: t.name,
                  onSelect: () =>
                    bulk.mutate({ ids: [lead.id], action: "tag_add", payload: { tag_id: t.id }, tag: { id: t.id, name: t.name, color: t.color } }),
                }))
              : [{ label: tags.isLoading ? "Loading tags…" : "No more tags. Add them in Settings → Tags.", disabled: true }]
          }
        />
      )}
    </section>
  );
}

export function DetailsPanel({ lead, canEdit, className }: { lead: LeadDetail; canEdit: boolean; className?: string }) {
  const save = useSaveLead(lead);
  const utm = [lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean).join(" / ");
  const text = (key: "name" | "email" | "phone" | "company" | "company_size") => (next: string) =>
    save({ [key]: key === "name" || key === "email" ? next : next || null } as LeadEditable);
  return (
    <section aria-labelledby="details-title" className={cn("flex flex-col gap-3", className)}>
      <h2 id="details-title" className="text-xs font-semibold text-ink-3">
        Details
      </h2>
      <InlineField label="Name" value={lead.name} editable={canEdit} onSave={text("name")} validate={(v) => (v.trim() ? null : "Enter a name.")} />
      <InlineField label="Email" type="email" inputMode="email" value={lead.email} editable={canEdit} onSave={text("email")} />
      <InlineField label="Phone" type="tel" inputMode="tel" value={lead.phone ?? ""} editable={canEdit} onSave={text("phone")} />
      <InlineField label="Company" value={lead.company ?? ""} editable={canEdit} onSave={text("company")} />
      <InlineField label="Company size" value={lead.company_size ?? ""} editable={canEdit} onSave={text("company_size")} />
      <InlineField
        label="Source"
        type="select"
        options={SOURCE_OPTIONS}
        value={lead.source ?? "other"}
        editable={canEdit}
        display={SOURCE_OPTIONS.find((o) => o.value === lead.source)?.label}
        onSave={(v) => save({ source: v as LeadDetail["source"] })}
      />
      <dl className="flex flex-col gap-3">
        {utm && <ReadOnly label="UTM">{utm}</ReadOnly>}
        {lead.referrer && <ReadOnly label="Referrer">{lead.referrer}</ReadOnly>}
        <ReadOnly label="Created by">
          {lead.created_by?.full_name ?? "Capture form"}
          {lead.created_at && <span className="text-ink-3"> · {formatRelative(lead.created_at)}</span>}
        </ReadOnly>
        <ReadOnly label="First response">{responseTime(lead)}</ReadOnly>
        {lead.status === "lost" && <ReadOnly label="Lost reason">{lead.lost_reason || "No reason given"}</ReadOnly>}
      </dl>
      <InlineField label="Message" type="textarea" value={lead.message ?? ""} editable={canEdit} onSave={(v) => save({ message: v || null })} />
    </section>
  );
}
