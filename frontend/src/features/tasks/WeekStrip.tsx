// 7-day week strip on Tasks at ≥1600 (spec §7.8): one row per day from today,
// task chips inside; drag a chip to another day to reschedule (pointer, or
// Space then arrow keys then Space). Timed tasks keep their time of day.
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import { useRef, useState } from "react";
import { addDays, localDateKey, localTime, zonedToUtc } from "../../lib/dates";
import type { Task } from "../../lib/types";
import { cn } from "../../ui/cn";
import { useUpdateTask } from "./taskMutations";

function dayLabel(key: string): { weekday: string; date: string } {
  const d = new Date(`${key}T12:00:00Z`);
  return {
    weekday: new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" }).format(d),
    date: new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(d),
  };
}

/** The due body that moves `task` to `day`, keeping its time of day. */
export function moveToDay(task: Task, day: string, tz: string): { due_at: string; due_has_time: boolean } {
  if (task.due_has_time && task.due_at) {
    const t = localTime(new Date(task.due_at), tz);
    return { due_at: zonedToUtc(day, t.hour, t.minute, tz).toISOString(), due_has_time: true };
  }
  return { due_at: day, due_has_time: false };
}

function Chip({ task, selected, onOpen }: { task: Task; selected: boolean; onOpen: (task: Task) => void }) {
  const { setNodeRef, attributes, listeners, isDragging, transform } = useDraggable({ id: task.id, data: { task } });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      onClick={() => onOpen(task)}
      aria-roledescription="Draggable task"
      style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y - 2}px, 0)` } : undefined}
      className={cn(
        "max-w-full truncate rounded-full border border-line bg-surface px-3 py-1 text-sm text-ink",
        "hover:border-ember",
        selected && "border-ember",
        isDragging && "relative z-10 shadow-lg",
      )}
    >
      {task.title}
    </button>
  );
}

function Day({ day, isToday, tasks, selectedId, onOpen }: { day: string; isToday: boolean; tasks: Task[]; selectedId: string | null; onOpen: (task: Task) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: day });
  const label = dayLabel(day);
  return (
    <li
      ref={setNodeRef}
      aria-label={`${label.weekday} ${label.date}, ${tasks.length} task${tasks.length === 1 ? "" : "s"}`}
      className={cn("flex min-h-[64px] gap-3 border-b border-line px-3 py-2 last:border-b-0", isOver && "bg-sunken")}
    >
      <div className="w-14 shrink-0">
        <p className={cn("text-sm font-semibold", isToday ? "text-ember" : "text-ink")}>{isToday ? "Today" : label.weekday}</p>
        <p className="text-xs text-ink-3">{label.date}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-wrap content-start gap-1.5">
        {tasks.length === 0 ? <span className="self-center text-sm text-ink-3">Free</span> : tasks.map((t) => <Chip key={t.id} task={t} selected={t.id === selectedId} onOpen={onOpen} />)}
      </div>
    </li>
  );
}

export function WeekStrip({ tasks, tz, selectedId, onOpen, className }: { tasks: Task[]; tz: string; selectedId: string | null; onOpen: (task: Task) => void; className?: string }) {
  const update = useUpdateTask();
  const today = localDateKey(new Date(), tz);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const byDay = new Map<string, Task[]>(days.map((d) => [d, []]));
  for (const t of tasks) {
    if (t.done_at || !t.due_at) continue;
    byDay.get(localDateKey(new Date(t.due_at), tz))?.push(t);
  }
  const keyTarget = useRef<string | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const coordinateGetter: KeyboardCoordinateGetter = (event, { context, currentCoordinates }) => {
    const step = event.code === "ArrowDown" || event.code === "ArrowRight" ? 1 : event.code === "ArrowUp" || event.code === "ArrowLeft" ? -1 : 0;
    if (event.code.startsWith("Arrow")) event.preventDefault();
    if (!step || !keyTarget.current) return undefined;
    const at = Math.max(0, days.indexOf(keyTarget.current));
    const next = days[Math.min(days.length - 1, Math.max(0, at + step))];
    keyTarget.current = next;
    const label = dayLabel(next);
    setAnnouncement(`Over ${label.weekday} ${label.date}`);
    const rect = context.droppableRects.get(next);
    return rect ? { x: rect.left + 8, y: rect.top + 8 } : currentCoordinates;
  };
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter, keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] } }),
  );
  const collisionDetection: CollisionDetection = (args) => {
    if (keyTarget.current) return [{ id: keyTarget.current }];
    const hit = args.droppableContainers.filter((c) => {
      const rect = args.droppableRects.get(c.id);
      const p = args.pointerCoordinates;
      return rect && p && p.x >= rect.left && p.x <= rect.right && p.y >= rect.top && p.y <= rect.bottom;
    });
    return hit.map((c) => ({ id: c.id }));
  };

  function onDragStart({ active, activatorEvent }: DragStartEvent) {
    const task = active.data.current?.task as Task | undefined;
    if (!task?.due_at) return;
    keyTarget.current = activatorEvent instanceof KeyboardEvent ? localDateKey(new Date(task.due_at), tz) : null;
    setAnnouncement(`Picked up ${task.title}.`);
  }

  function onDragEnd({ active, over }: DragEndEvent) {
    keyTarget.current = null;
    const task = active.data.current?.task as Task | undefined;
    if (!task || !over || !task.due_at) return;
    const day = String(over.id);
    if (day === localDateKey(new Date(task.due_at), tz)) return;
    const label = dayLabel(day);
    update.mutate({ task, body: moveToDay(task, day, tz), message: `Moved to ${label.weekday} ${label.date}` });
    setAnnouncement(`Moved ${task.title} to ${label.weekday} ${label.date}.`);
  }

  return (
    <section aria-labelledby="week-title" className={cn("flex min-w-0 flex-col gap-2", className)}>
      <h2 id="week-title" className="text-xs font-semibold text-ink-3">
        Next 7 days
      </h2>
      <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => (keyTarget.current = null)}>
        <ul className="rounded-card border border-line bg-surface">
          {days.map((d) => (
            <Day key={d} day={d} isToday={d === today} tasks={byDay.get(d) ?? []} selectedId={selectedId} onOpen={onOpen} />
          ))}
        </ul>
      </DndContext>
      <p className="text-xs text-ink-3">Drag a task to another day to move it. With the keyboard: Space, arrow keys, Space.</p>
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </section>
  );
}
