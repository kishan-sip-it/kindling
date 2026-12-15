// Recent admin actions (spec §2.2 S9): who did what to whom, newest first.
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import type { UserBrief } from "../../lib/types";
import { Skeleton } from "../../ui/Skeleton";

interface AuditEvent {
  id: string;
  action: string;
  actor: UserBrief | null;
  target: UserBrief | null;
  meta: Record<string, unknown>;
  created_at: string;
}

const VERBS: Record<string, string> = {
  user_invited: "invited",
  user_updated: "updated",
  user_deactivated: "turned off",
  user_reactivated: "turned on",
  password_reset: "reset the password of",
  workspace_updated: "changed workspace settings",
  form_key_rotated: "rotated the capture form link",
  export: "exported leads",
  imported: "imported leads",
};

export function auditText(e: AuditEvent): string {
  const who = e.actor?.full_name ?? "Someone";
  const verb = VERBS[e.action] ?? e.action.replace(/_/g, " ");
  return e.target ? `${who} ${verb} ${e.target.full_name}` : `${who} ${verb}`;
}

export function AuditList() {
  const query = useQuery({
    queryKey: ["audit"],
    queryFn: () => api.get<{ items: AuditEvent[] }>("/api/audit", { page_size: 20 }),
  });
  const items = query.data?.items ?? [];
  return (
    <section aria-labelledby="audit-title" className="flex flex-col gap-2">
      <h2 id="audit-title" className="text-xs font-semibold text-ink-3">
        Recent changes
      </h2>
      {query.isPending ? (
        <Skeleton lines={4} />
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-3">No admin changes yet.</p>
      ) : (
        <ul className="rounded-card border border-line bg-surface">
          {items.map((e) => (
            <li key={e.id} className="flex items-baseline justify-between gap-3 border-b border-line px-3 py-2 last:border-b-0">
              <span className="min-w-0 text-sm text-ink">{auditText(e)}</span>
              <time dateTime={e.created_at} className="num shrink-0 text-xs text-ink-3">
                {formatRelative(e.created_at)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
