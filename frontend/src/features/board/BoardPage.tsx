// Board `/board` (spec §7.6). 390: stage tabs with counts, one column per
// screen with scroll-snap (88vw, the next column peeks), "Move to…" sheet, no
// touch drag. 768–1599: Spark, Warming, Catching fill the width; Won and Lost
// are 120 px slim columns that expand on click. ≥1600: all five full width.
// Moving: dnd-kit pointer + keyboard sensors (Space lifts, arrows pick a
// column, Space drops, Esc cancels) with a live region; Lost asks why.
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import { STAGES, isStageKey, stageLabel } from "../../lib/stages";
import type { Lead, PipelineColumn, StageKey } from "../../lib/types";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/useMediaQuery";
import { useSignedInMe } from "../../lib/useMe";
import { useUrlFilters } from "../../lib/useUrlFilters";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { EmptyState } from "../../ui/EmptyState";
import { Skeleton } from "../../ui/Skeleton";
import { FilterBar, MobileFilterBar } from "../leads/FilterBar";
import { useChangeStage } from "../leads/leadMutations";
import { WIDE_QUERY } from "../leads/LeadsPage";
import { filtersToQuery, hasFilters } from "../leads/listing";
import { BoardCard, BoardCardOverlay } from "./BoardCard";
import { BoardColumn } from "./BoardColumn";
import { BoardListToggle } from "./BoardListToggle";
import { LostReasonDialog } from "./LostReasonDialog";
import { SlimColumn } from "./SlimColumn";

const SLIM_STAGES: readonly StageKey[] = ["won", "lost"];

const SCREEN_READER_INSTRUCTIONS =
  "To move a lead, press Space on its drag handle. Use the left and right arrow keys to pick a column, Space to drop it there, Escape to cancel.";

// dnd-kit's own announcements stay quiet: the board writes every message to
// its "Board updates" live region instead (keyboard moves need column names).
const SILENT = { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined };

export function BoardPage() {
  const me = useSignedInMe();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [filters] = useUrlFilters();
  const [, setParams] = useSearchParams();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const wide = useMediaQuery(WIDE_QUERY);
  const settings = me.workspace.settings;
  const mode = settings.stage_label_mode ?? "themed";
  const currency = settings.currency ?? "INR";
  const staleDays = settings.stale_days ?? 7;

  const query = useQuery({
    queryKey: qk.pipeline(filters),
    queryFn: () => api.get<PipelineColumn[]>("/api/pipeline", filtersToQuery(filters)),
    placeholderData: keepPreviousData,
  });
  const columns = STAGES.map((s) => query.data?.find((c) => c.status === s.key)).filter((c): c is PipelineColumn => !!c);

  const changeStage = useChangeStage();
  const [announcement, setAnnouncement] = useState("");
  const [lostFor, setLostFor] = useState<Lead | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<StageKey>>(() => new Set());
  const [dragging, setDragging] = useState<Lead | null>(null);
  const [loadingMore, setLoadingMore] = useState<StageKey | null>(null);

  function move(lead: Lead, status: StageKey) {
    if (status === lead.status) {
      setAnnouncement(`${lead.name} stays in ${stageLabel(lead.status, mode)}`);
      return;
    }
    if (status === "lost") {
      setLostFor(lead);
      return;
    }
    changeStage.mutate({ lead, status });
    setAnnouncement(`${lead.name} moved to ${stageLabel(status, mode)}`);
  }

  // Keyboard drags pick columns by order, not by geometry: the arrow keys
  // step through the visible columns and the drop goes where they point.
  const keyTarget = useRef<StageKey | null>(null);
  const order = useRef<StageKey[]>([]);
  order.current = columns.map((c) => c.status);
  const draggingRef = useRef<Lead | null>(null);

  const coordinateGetter: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
    const step = event.code === "ArrowRight" ? 1 : event.code === "ArrowLeft" ? -1 : 0;
    if (event.code.startsWith("Arrow")) event.preventDefault();
    if (!step || !keyTarget.current) return undefined;
    const keys = order.current;
    const at = Math.max(0, keys.indexOf(keyTarget.current));
    const next = keys[Math.min(keys.length - 1, Math.max(0, at + step))];
    keyTarget.current = next;
    const lead = draggingRef.current;
    if (lead) setAnnouncement(`${lead.name} is over ${stageLabel(next, mode)}`);
    const rect = context.droppableRects.get(next);
    return rect ? { x: rect.left + 8, y: rect.top + 48 } : currentCoordinates;
  };

  const pointer = useSensor(PointerSensor, { activationConstraint: { distance: 6 } });
  const keyboard = useSensor(KeyboardSensor, {
    coordinateGetter,
    keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
  });
  // Phones get no drag at all (no touch drag; "Move to…" instead).
  const sensors = useSensors(desktop ? pointer : null, desktop ? keyboard : null);

  const collisionDetection: CollisionDetection = (args) => {
    if (keyTarget.current) return [{ id: keyTarget.current }];
    const within = pointerWithin(args);
    return within.length ? within : rectIntersection(args);
  };

  function onDragStart({ active, activatorEvent }: DragStartEvent) {
    const lead = active.data.current?.lead as Lead | undefined;
    if (!lead) return;
    draggingRef.current = lead;
    setDragging(lead);
    keyTarget.current = activatorEvent instanceof KeyboardEvent ? lead.status : null;
    setAnnouncement(`Picked up ${lead.name} in ${stageLabel(lead.status, mode)}.`);
  }

  function endDrag() {
    keyTarget.current = null;
    draggingRef.current = null;
    setDragging(null);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    const lead = active.data.current?.lead as Lead | undefined;
    const target = keyTarget.current ?? over?.id ?? null;
    endDrag();
    if (lead && isStageKey(target)) move(lead, target);
  }

  function onDragCancel() {
    const lead = draggingRef.current;
    endDrag();
    if (lead) setAnnouncement(`Move cancelled. ${lead.name} stays in ${stageLabel(lead.status, mode)}`);
  }

  async function loadMore(column: PipelineColumn) {
    setLoadingMore(column.status);
    try {
      const page = await api.get<PipelineColumn[]>("/api/pipeline", {
        ...filtersToQuery(filters),
        status: column.status,
        offset: column.items.length,
      });
      const extra = page.find((c) => c.status === column.status)?.items ?? [];
      client.setQueryData<PipelineColumn[]>(qk.pipeline(filters), (old) =>
        old?.map((c) => {
          if (c.status !== column.status) return c;
          const seen = new Set(c.items.map((l) => l.id));
          return { ...c, items: [...c.items, ...extra.filter((l) => !seen.has(l.id))] };
        }),
      );
    } catch {
      toast.error("Couldn't load more leads. Check your connection and try again.");
    } finally {
      setLoadingMore(null);
    }
  }

  // Phones: which stage tab is on screen follows the horizontal scroll.
  const scroller = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(0);
  useEffect(() => {
    const el = scroller.current;
    if (desktop || !el) return;
    const onScroll = () => {
      const first = el.firstElementChild as HTMLElement | null;
      const width = first ? first.offsetWidth + 12 : el.clientWidth;
      setVisible(width ? Math.round(el.scrollLeft / width) : 0);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [desktop, query.data]);

  const cardProps = { mode, currency, tz: me.timezone, staleDays, onMove: move, draggable: desktop, sheet: !desktop };
  const total = columns.reduce((sum, c) => sum + c.count, 0);

  let body;
  if (query.isPending) {
    body = (
      <div className="grid flex-1 gap-3 md:grid-cols-3 2xl:grid-cols-5">
        {Array.from({ length: desktop ? (wide ? 5 : 3) : 1 }, (_, i) => (
          <Skeleton key={i} lines={5} className="h-24" />
        ))}
      </div>
    );
  } else if (query.isError) {
    body = (
      <EmptyState
        title="Couldn't load the board."
        body="Check your connection and try again."
        action={<Button onClick={() => query.refetch()}>Try again</Button>}
      />
    );
  } else if (total === 0) {
    body = hasFilters(filters) ? (
      <EmptyState title="No leads match these filters." action={<Button onClick={() => setParams(new URLSearchParams())}>Clear filters</Button>} />
    ) : (
      <EmptyState
        title="No leads yet. Share your form or add one by hand."
        action={
          <Button variant="primary" onClick={() => navigate("/leads/new")}>
            Add a lead
          </Button>
        }
      />
    );
  } else if (!desktop) {
    body = (
      <>
        <div role="group" aria-label="Stages" className="scrollbar-none -mx-4 flex gap-1 overflow-x-auto px-4">
          {columns.map((c, i) => (
            <button
              key={c.status}
              type="button"
              aria-pressed={visible === i}
              onClick={() => {
                const el = scroller.current?.children[i] as HTMLElement | undefined;
                el?.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
                setVisible(i);
              }}
              className={cn(
                "inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm",
                visible === i ? "border-ember bg-ember-soft font-semibold text-ink" : "border-line bg-surface text-ink-2",
              )}
            >
              <span>{stageLabel(c.status, mode)}</span> <span className="num text-ink-3">{c.count}</span>
            </button>
          ))}
        </div>
        <div ref={scroller} className="scrollbar-none -mx-4 flex flex-1 snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2">
          {columns.map((c) => (
            <BoardColumn
              key={c.status}
              column={c}
              mode={mode}
              currency={currency}
              onLoadMore={() => loadMore(c)}
              loadingMore={loadingMore === c.status}
              className="w-[88vw] shrink-0 snap-start"
            >
              {c.items.map((lead) => (
                <BoardCard key={lead.id} lead={lead} {...cardProps} />
              ))}
            </BoardColumn>
          ))}
        </div>
      </>
    );
  } else {
    body = (
      <div className="relative flex flex-1 items-stretch gap-3 overflow-x-auto pb-2">
        {columns.map((c, i) => {
          const slim = !wide && SLIM_STAGES.includes(c.status) && !expanded.has(c.status);
          if (slim) {
            return (
              <SlimColumn
                key={c.status}
                column={c}
                mode={mode}
                currency={currency}
                onExpand={() => setExpanded((prev) => new Set(prev).add(c.status))}
              />
            );
          }
          return (
            <BoardColumn
              key={c.status}
              column={c}
              mode={mode}
              currency={currency}
              onLoadMore={() => loadMore(c)}
              loadingMore={loadingMore === c.status}
              className="min-w-[220px] flex-1 basis-0"
              third={wide && i === 2}
            >
              {c.items.map((lead) => (
                <BoardCard key={lead.id} lead={lead} {...cardProps} />
              ))}
            </BoardColumn>
          );
        })}
      </div>
    );
  }

  return (
    <section aria-labelledby="board-title" className="flex min-w-0 flex-1 flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 id="board-title" className="font-display text-xl text-ink">
          Board
        </h1>
        <BoardListToggle current="board" />
        <div className="ml-auto flex items-center gap-2">
          {desktop && !wide && expanded.size > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setExpanded(new Set())}>
              Fold Won and Lost
            </Button>
          )}
          <Button
            variant="primary"
            icon={<Plus aria-hidden className="size-4" strokeWidth={2} />}
            onClick={() => navigate("/leads/new")}
            className="hidden md:inline-flex"
          >
            New lead
          </Button>
        </div>
      </header>

      {desktop ? <FilterBar /> : <MobileFilterBar />}

      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
        accessibility={{ announcements: SILENT, screenReaderInstructions: { draggable: SCREEN_READER_INSTRUCTIONS } }}
      >
        {body}
        <DragOverlay dropAnimation={null}>{dragging ? <BoardCardOverlay lead={dragging} {...cardProps} /> : null}</DragOverlay>
      </DndContext>

      <div role="status" aria-live="polite" aria-label="Board updates" className="sr-only">
        {announcement}
      </div>

      <LostReasonDialog
        open={lostFor !== null}
        onOpenChange={(open) => {
          if (!open) setLostFor(null);
        }}
        onConfirm={(reason) => {
          if (!lostFor) return;
          changeStage.mutate({ lead: lostFor, status: "lost", lost_reason: reason });
          setAnnouncement(`${lostFor.name} moved to ${stageLabel("lost", mode)}`);
        }}
      />
    </section>
  );
}
