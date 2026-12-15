// Lead detail `/leads/:id` (spec §7.7).
// 390: compact sticky header, Claim and the next-step card first, tabs
// Timeline | Details | Tasks, sticky bottom bar (Claim or Log, Next step,
// Stage), composer as a bottom sheet.
// 768–1599: timeline + composer (fluid) | 360 px sticky right column.
// ≥1600: details + tags 320 px | timeline (fluid) | 360 px next step, tasks, Related.
import { useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { isApiError } from "../../lib/api";
import type { StageKey } from "../../lib/types";
import { useHideFab } from "../../app/shell/fab";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/useMediaQuery";
import { useSignedInMe } from "../../lib/useMe";
import { Button, buttonClass } from "../../ui/Button";
import { Sheet } from "../../ui/Sheet";
import { Skeleton } from "../../ui/Skeleton";
import { StagePill } from "../../ui/StagePill";
import { Tabs } from "../../ui/Tabs";
import { LostReasonDialog } from "../board/LostReasonDialog";
import { WIDE_QUERY } from "../leads/LeadsPage";
import { useChangeStage, useClaim } from "../leads/leadMutations";
import { useLeadDetail } from "../leads/PreviewPane";
import { Composer } from "./Composer";
import { DetailsPanel, TagsPanel } from "./DetailsPanel";
import { DealFields, LeadHeader, LeadMenu } from "./LeadHeader";
import { HeatStepper } from "./HeatStepper";
import { NextStepCard } from "./NextStepCard";
import { QuickActions } from "./QuickActions";
import { DuplicateBanner, RelatedLeads } from "./RelatedLeads";
import { TaskForm, TasksPanel } from "./TasksPanel";
import { Timeline } from "./Timeline";

const column = "flex flex-col gap-6";
const rail = "flex flex-col gap-6 border-line bg-surface p-6 xl:sticky xl:top-0 xl:h-dvh xl:overflow-y-auto";

export function LeadPage() {
  const { id = "" } = useParams();
  const me = useSignedInMe();
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const wide = useMediaQuery(WIDE_QUERY);
  // Phones: the lead's own action bar sits above the tab bar, where the "+" would float.
  useHideFab(!desktop);
  const { data: lead, error } = useLeadDetail(id);
  const changeStage = useChangeStage();
  const claim = useClaim();
  const [lostOpen, setLostOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [stageOpen, setStageOpen] = useState(false);
  const [tab, setTab] = useState("timeline");
  const composerRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLElement>(null);

  if (error) {
    const missing = isApiError(error) && error.status === 404;
    return (
      <div className="flex flex-col items-start gap-3 p-6">
        <p className="text-base text-ink">{missing ? "This lead doesn't exist or was deleted." : "Couldn't load this lead. Reload to try again."}</p>
        <Link to="/leads" className={buttonClass("secondary", "sm")}>
          Back to Leads
        </Link>
      </div>
    );
  }
  if (!lead) return <Skeleton lines={10} className="m-6 h-8" />;

  const canEdit = me.role === "admin" || lead.assigned_to_id === me.id;
  const unassigned = !lead.assigned_to_id;

  function onStage(status: StageKey) {
    if (!lead || status === lead.status) return;
    setStageOpen(false);
    if (status === "lost") setLostOpen(true);
    else changeStage.mutate({ lead, status });
  }

  function focusComposer() {
    if (!desktop) return setLogOpen(true);
    composerRef.current?.querySelector("textarea")?.focus();
  }

  const quick = <QuickActions lead={lead} canEdit={canEdit} onLog={focusComposer} onAddTask={() => setTaskOpen(true)} />;
  const next = <NextStepCard ref={nextRef} lead={lead} canEdit={canEdit} tz={me.timezone} />;
  const timeline = <Timeline lead={lead} mode={mode} tz={me.timezone} />;
  const details = <DetailsPanel lead={lead} canEdit={canEdit} />;
  const tags = <TagsPanel lead={lead} canEdit={canEdit} />;
  const tasks = <TasksPanel lead={lead} canEdit={canEdit} tz={me.timezone} />;
  const composer = canEdit && (
    <div ref={composerRef}>
      <Composer lead={lead} />
    </div>
  );

  const dialogs = (
    <>
      <LostReasonDialog open={lostOpen} onOpenChange={setLostOpen} onConfirm={(reason) => changeStage.mutate({ lead, status: "lost", lost_reason: reason })} />
      <Sheet open={taskOpen} onOpenChange={setTaskOpen} title="Add task">
        <TaskForm lead={lead} onDone={() => setTaskOpen(false)} />
      </Sheet>
    </>
  );

  if (!desktop) {
    return (
      <div className="flex min-h-dvh flex-col pb-24">
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-line bg-surface px-4 py-2">
          <h1 className="font-display min-w-0 flex-1 truncate text-xl text-ink">{lead.name}</h1>
          <StagePill stage={lead.status} mode={mode} />
          <LeadMenu lead={lead} canEdit={canEdit} />
        </header>
        <div className="flex flex-col gap-4 p-4">
          {unassigned && (
            <Button variant="primary" onClick={() => claim.mutate({ lead })}>
              Claim lead
            </Button>
          )}
          {next}
          <DuplicateBanner leadId={lead.id} />
          {quick}
          <Tabs
            label="Lead sections"
            value={tab}
            onValueChange={setTab}
            items={[
              { value: "timeline", label: "Timeline", content: timeline },
              {
                value: "details",
                label: "Details",
                content: (
                  <div className={column}>
                    {lead.company && <p className="text-sm text-ink-2">{lead.company}</p>}
                    <DealFields lead={lead} canEdit={canEdit} />
                    {details}
                    {tags}
                  </div>
                ),
              },
              { value: "tasks", label: "Tasks", count: lead.open_tasks?.length ?? 0, content: tasks },
            ]}
          />
        </div>
        <div
          role="toolbar"
          aria-label="Lead actions"
          className="fixed inset-x-0 bottom-[calc(56px+var(--safe-bottom))] z-30 grid grid-cols-3 gap-2 border-t border-line bg-surface px-4 py-2"
        >
          {unassigned ? (
            <Button variant="primary" onClick={() => claim.mutate({ lead })}>
              Claim
            </Button>
          ) : (
            <Button variant="primary" disabled={!canEdit} onClick={() => setLogOpen(true)}>
              Log
            </Button>
          )}
          <Button
            onClick={() => {
              nextRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
              nextRef.current?.querySelector("button")?.focus();
            }}
          >
            Next step
          </Button>
          <Button disabled={!canEdit} onClick={() => setStageOpen(true)}>
            Stage
          </Button>
        </div>
        <Sheet open={logOpen} onOpenChange={setLogOpen} side="bottom" title="Log activity">
          <Composer lead={lead} onDone={() => setLogOpen(false)} className="border-0 p-0" />
        </Sheet>
        <Sheet open={stageOpen} onOpenChange={setStageOpen} side="bottom" title="Move to stage">
          <HeatStepper stage={lead.status} mode={mode} disabled={!canEdit} onPick={onStage} className="flex-col" />
        </Sheet>
        {dialogs}
      </div>
    );
  }

  const main = (
    <div className={`${column} min-w-0 p-6`}>
      <LeadHeader lead={lead} mode={mode} canEdit={canEdit} onStage={onStage} />
      {quick}
      <DuplicateBanner leadId={lead.id} />
      {composer}
      {timeline}
    </div>
  );

  if (wide) {
    return (
      <div className="grid min-h-dvh grid-cols-[320px_minmax(0,1fr)_360px] items-start">
        <aside aria-label="Lead details" className={`${rail} border-r`}>
          {details}
          {tags}
        </aside>
        {main}
        <aside data-third-column aria-label="Next step and tasks" className={`${rail} border-l`}>
          {next}
          {tasks}
          <RelatedLeads leadId={lead.id} mode={mode} />
        </aside>
        {dialogs}
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)_360px] items-start">
      {main}
      <aside aria-label="Next step and details" className={`${rail} sticky top-0 h-dvh overflow-y-auto border-l`}>
        {next}
        {details}
        {tags}
        {tasks}
      </aside>
      {dialogs}
    </div>
  );
}
