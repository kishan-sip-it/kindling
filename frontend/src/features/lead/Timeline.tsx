// Lead timeline (spec §7.7): newest first, grouped by day. People's entries
// are cards, system events one quiet line with names, completed tasks with a
// check, an "edited" marker. The form message is pinned at the bottom as
// "How it started".
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import type { ActivityKind, LeadDetail, StageLabelMode, TimelineItem, TimelineResponse } from "../../lib/types";
import { cn } from "../../ui/cn";
import { Skeleton } from "../../ui/Skeleton";
import { eventText } from "../leads/PreviewPane";
import { OUTCOME_OPTIONS } from "../today/LogWhatHappened";

export const EMPTY_TIMELINE = "No activity yet. Log the first call to start the response clock.";

const KIND_TITLE: Record<ActivityKind, string> = {
  call: "Call",
  email: "Email",
  meeting: "Meeting",
  whatsapp: "WhatsApp",
  note: "Note",
};

function dayKey(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function dayHeading(key: string, tz: string): string {
  const today = dayKey(new Date().toISOString(), tz);
  const yesterday = dayKey(new Date(Date.now() - 86_400_000).toISOString(), tz);
  if (key === today) return "Today";
  if (key === yesterday) return "Yesterday";
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function Entry({ item, mode }: { item: TimelineItem; mode: StageLabelMode }) {
  const who = item.actor?.full_name ?? "Kindling";
  const when = formatRelative(item.at);
  if (item.type === "event") {
    return (
      <article className="flex items-baseline gap-2 px-1 text-sm text-ink-3">
        <span className="min-w-0">{`${who} ${eventText(item, mode)}`}</span>
        <span className="num shrink-0 text-xs">· {when}</span>
      </article>
    );
  }
  if (item.type === "task_done") {
    return (
      <article className="flex items-baseline gap-2 px-1 text-sm text-ink-2">
        <Check aria-hidden className="size-4 shrink-0 self-center text-ember" strokeWidth={2} />
        <span className="min-w-0">{`${who} completed "${item.title}"`}</span>
        <span className="num shrink-0 text-xs text-ink-3">· {when}</span>
      </article>
    );
  }
  const outcome = OUTCOME_OPTIONS.find((o) => o.value === item.outcome)?.label;
  const pending = item.id.startsWith("pending-");
  return (
    <article aria-busy={pending || undefined} className={cn("rounded-card border border-line bg-surface p-3", pending && "opacity-70")}>
      <header className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold text-ink">{KIND_TITLE[item.kind]}</span>
        {outcome && <span className="text-ink-2">· {outcome}</span>}
        <span className="text-ink-2">· {who}</span>
        <span className="num ml-auto text-xs text-ink-3">
          {when}
          {item.edited_at && " · edited"}
        </span>
      </header>
      {item.content && <p className="mt-1 max-w-[75ch] whitespace-pre-line text-base text-ink md:text-sm">{item.content}</p>}
    </article>
  );
}

export function useTimeline(leadId: string) {
  return useQuery({
    queryKey: qk.timeline(leadId),
    queryFn: () => api.get<TimelineResponse>(`/api/leads/${leadId}/timeline`),
  });
}

export function Timeline({ lead, mode, tz }: { lead: LeadDetail; mode: StageLabelMode; tz: string }) {
  const { data, isError } = useTimeline(lead.id);
  const items = data?.items ?? [];
  const groups: Array<{ key: string; items: TimelineItem[] }> = [];
  for (const item of items) {
    const key = dayKey(item.at, tz);
    const last = groups[groups.length - 1];
    if (last?.key === key) last.items.push(item);
    else groups.push({ key, items: [item] });
  }
  const utm = [lead.utm_source, lead.utm_medium, lead.utm_campaign].filter(Boolean).join(" / ");

  return (
    <div className="flex flex-col gap-4">
      {isError && <p className="text-sm text-danger">Couldn't load the timeline. Reload to try again.</p>}
      {!data && !isError && <Skeleton lines={4} className="h-10" />}
      {data && !items.some((i) => i.type === "activity") && <p className="text-sm text-ink-2">{EMPTY_TIMELINE}</p>}
      {/* A labelled section, not role=feed: a feed may own only articles, and the day headings sit between them. */}
      <section aria-label="Timeline" aria-busy={!data} className="flex flex-col gap-4">
        {groups.map((g) => (
          <div key={g.key} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-ink-3">{dayHeading(g.key, tz)}</h3>
            {g.items.map((item) => (
              <Entry key={`${item.type}-${item.id}`} item={item} mode={mode} />
            ))}
          </div>
        ))}
      </section>
      {(lead.message || utm) && (
        <section aria-labelledby="how-it-started" className="rounded-card border border-dashed border-line p-3">
          <h3 id="how-it-started" className="text-xs font-semibold text-ink-3">
            How it started
            {lead.created_at && <span className="num font-normal"> · {formatRelative(lead.created_at)}</span>}
          </h3>
          {lead.message && <p className="mt-1 max-w-[75ch] whitespace-pre-line text-sm text-ink">{lead.message}</p>}
          {utm && <p className="mt-1 text-xs text-ink-3">UTM {utm}</p>}
        </section>
      )}
    </div>
  );
}
