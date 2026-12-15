// Today `/today` (spec §7.4). 390: KPIs 2×2, sections stacked and
// collapsible. 1366: KPI strip, then 7/12 follow-ups + waiting | 5/12 triage,
// going cold, no next step. ≥1600: three equal columns. Every number links to
// the list behind it; admins switch between "Me" and "Team".
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { qk } from "../../lib/queryKeys";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { EmptyState } from "../../ui/EmptyState";
import { Skeleton } from "../../ui/Skeleton";
import { fetchToday } from "../../app/shell/nav";
import { localDatePlus } from "../tasks/taskMutations";
import { FollowUps } from "./FollowUps";
import { GoingCold } from "./GoingCold";
import { KpiStrip, type KpiLinks } from "./KpiStrip";
import { NoNextStep } from "./NoNextStep";
import { TriageList } from "./TriageList";
import { WaitingList } from "./WaitingList";

type Scope = "me" | "team";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Monday of this week in `tz`, as YYYY-MM-DD (matches the API's "new this week"). */
function mondayOf(tz: string, now = new Date()): string {
  let weekday = "Mon";
  try {
    weekday = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(now);
  } catch {
    weekday = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short" }).format(now);
  }
  return localDatePlus(-Math.max(0, WEEKDAYS.indexOf(weekday)), tz, now);
}

function todayLabel(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(new Date());
  } catch {
    return "";
  }
}

/** Where each number on Today leads: the same filter as the API's query. */
export function todayLinks(scope: Scope, tz: string) {
  const mine = scope === "me";
  const leads = (qs: string) => `/leads?${qs}${mine ? "&owner=me" : ""}`;
  const tasks = (due: string) => `/tasks?due=${due}${mine ? "" : "&owner=all"}`;
  const kpis: KpiLinks = {
    open: leads("status=new&status=contacted&status=qualified"),
    newThisWeek: leads(`created_from=${mondayOf(tz)}`),
    won: leads("view=won_this_month"),
    overdue: tasks("overdue"),
  };
  return {
    kpis,
    followUps: tasks("today"),
    waiting: leads("view=waiting"),
    triage: "/leads?status=new&owner=none",
    goingCold: leads("view=stale"),
    noNextStep: leads("view=no_next_step"),
  };
}

function ScopeToggle({ scope, onChange }: { scope: Scope; onChange: (scope: Scope) => void }) {
  return (
    <div role="radiogroup" aria-label="Whose day" className="inline-flex rounded-ctl border border-line bg-surface p-0.5">
      {(["me", "team"] as const).map((value) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={scope === value}
          onClick={() => onChange(value)}
          className={cn(
            "min-h-[40px] rounded-[5px] px-4 text-sm md:min-h-8",
            scope === value ? "bg-ember font-semibold text-ember-ink" : "text-ink-2 hover:bg-sunken hover:text-ink",
          )}
        >
          {value === "me" ? "Me" : "Team"}
        </button>
      ))}
    </div>
  );
}

function TodaySkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="xl:col-span-7">
          <Skeleton lines={6} className="h-10" />
        </div>
        <div className="xl:col-span-5">
          <Skeleton lines={6} className="h-10" />
        </div>
      </div>
    </div>
  );
}

export function TodayPage() {
  const me = useSignedInMe();
  const isAdmin = me.role === "admin";
  const [params, setParams] = useSearchParams();
  const scope: Scope = isAdmin && params.get("scope") === "team" ? "team" : "me";
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: qk.today(scope),
    queryFn: () => fetchToday(scope),
    staleTime: 30_000,
  });
  const links = todayLinks(scope, me.timezone);

  function setScope(next: Scope) {
    setParams(next === "team" ? { scope: "team" } : {}, { replace: true });
  }

  return (
    <section aria-labelledby="today-title" className="flex min-w-0 flex-col gap-4 md:gap-6">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 id="today-title" className="font-display text-xl text-ink">
          Today
        </h1>
        <p className="text-base text-ink-2">{todayLabel(me.timezone)}</p>
        {isAdmin && (
          <div className="ml-auto">
            <ScopeToggle scope={scope} onChange={setScope} />
          </div>
        )}
      </header>

      {isPending ? (
        <TodaySkeleton />
      ) : isError || !data ? (
        <EmptyState title="Couldn't load your day." body="Check your connection and try again." action={<Button onClick={() => refetch()}>Try again</Button>} />
      ) : (
        <>
          <KpiStrip kpis={data.kpis} links={links.kpis} />
          <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-12 2xl:grid-cols-3 2xl:gap-6">
            <div className="flex min-w-0 flex-col gap-4 md:col-span-2 xl:col-span-7 xl:row-span-2 2xl:col-span-1 2xl:row-span-1 2xl:gap-6">
              <FollowUps
                overdue={data.overdue}
                dueToday={data.due_today}
                total={data.overdue_total + data.due_today_total}
                viewAll={data.overdue_total > data.overdue.length ? links.kpis.overdue : links.followUps}
                showOwner={scope === "team"}
              />
              <WaitingList leads={data.waiting} total={data.waiting_total} viewAll={links.waiting} />
            </div>
            <div className="flex min-w-0 flex-col gap-4 xl:col-span-5 2xl:col-span-1 2xl:gap-6">
              <TriageList leads={data.triage} total={data.triage_total} viewAll={links.triage} />
            </div>
            <div data-third-column className="flex min-w-0 flex-col gap-4 xl:col-span-5 2xl:col-span-1 2xl:gap-6">
              <GoingCold leads={data.going_cold} total={data.going_cold_total} viewAll={links.goingCold} />
              <NoNextStep leads={data.no_next_step} total={data.no_next_step_total} viewAll={links.noNextStep} />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
