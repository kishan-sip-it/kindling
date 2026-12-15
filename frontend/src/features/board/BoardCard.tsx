// A lead on the board (spec §7.6): name, company, value, owner avatar, next
// step due (ember when overdue), tag dots and the cooling ember. At ≥768 a
// grip handle lifts it (pointer drag anywhere on the card, keyboard on the
// handle: Space, arrows, Space, Esc); every card also has "Move to…".
import { useDraggable } from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { OPEN_STAGES, getStage } from "../../lib/stages";
import type { Lead, StageKey, StageLabelMode, TagColor } from "../../lib/types";
import { Avatar } from "../../ui/Avatar";
import { cn } from "../../ui/cn";
import { CoolingEmber } from "../../ui/CoolingEmber";
import { Money } from "../../ui/Money";
import { NextStep } from "../leads/LeadsTable";
import { MoveToMenu } from "./MoveToMenu";

/** Tag dot colours (dots only: no text sits on them). */
export const TAG_DOT: Record<TagColor, string> = {
  gold: "#E9B949",
  amber: "#E58A2B",
  orange: "#EA580C",
  ember: "var(--ember)",
  rose: "#E11D48",
  sky: "#0284C7",
  teal: "#0D9488",
  stone: "#A8A29E",
};

export interface BoardCardProps {
  lead: Lead;
  mode: StageLabelMode;
  currency: string;
  tz: string;
  staleDays: number;
  onMove: (lead: Lead, status: StageKey) => void;
  /** Pointer + keyboard drag (≥768). */
  draggable: boolean;
  /** Phones: "Move to…" opens a bottom sheet. */
  sheet?: boolean;
}

function CardBody({ lead, mode, currency, tz, staleDays, onMove, sheet, handle }: Omit<BoardCardProps, "draggable"> & { handle?: ReactNode }) {
  const open = (OPEN_STAGES as readonly StageKey[]).includes(lead.status);
  return (
    <>
      <div className="flex items-start gap-1">
        {handle}
        <div className="min-w-0 flex-1 pt-0.5">
          <Link to={`/leads/${lead.id}`} className="block truncate font-semibold text-ink hover:underline">
            {lead.name}
          </Link>
          {lead.company && <p className="truncate text-sm text-ink-2">{lead.company}</p>}
        </div>
        <MoveToMenu lead={lead} mode={mode} sheet={sheet} onMove={(status) => onMove(lead, status)} />
      </div>
      <div className="mt-2 flex items-center gap-2 text-sm">
        <Money amount={lead.value_amount} currency={lead.currency || currency} className="font-semibold text-ink" />
        <NextStep lead={lead} tz={tz} className="min-w-0 truncate" />
        <span className="ml-auto flex shrink-0 items-center gap-1.5">
          {lead.tags.length > 0 && (
            <span role="img" aria-label={`Tags: ${lead.tags.map((t) => t.name).join(", ")}`} className="flex items-center gap-0.5">
              {lead.tags.slice(0, 4).map((t) => (
                <span key={t.id} title={t.name} className="size-2 rounded-full" style={{ backgroundColor: TAG_DOT[t.color] ?? TAG_DOT.stone }} />
              ))}
            </span>
          )}
          {open && <CoolingEmber lastTouchAt={lead.last_activity_at ?? lead.created_at} staleDays={staleDays} />}
          <Avatar name={lead.owner?.full_name ?? null} size="sm" />
        </span>
      </div>
    </>
  );
}

const cardClass = "rounded-card border border-line bg-surface p-3 border-l-4";

export function BoardCard(props: BoardCardProps) {
  const { lead, draggable } = props;
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: lead.id,
    data: { lead },
    disabled: !draggable,
  });
  const handle = draggable ? (
    <button
      ref={setActivatorNodeRef}
      type="button"
      {...attributes}
      aria-label={`Drag ${lead.name}`}
      title="Drag, or press Space and use the arrow keys"
      className="-ml-1 inline-flex size-8 shrink-0 cursor-grab items-center justify-center rounded-ctl text-ink-3 hover:bg-sunken hover:text-ink active:cursor-grabbing"
    >
      <GripVertical aria-hidden className="size-4" strokeWidth={1.75} />
    </button>
  ) : undefined;
  return (
    <li
      ref={setNodeRef}
      {...(draggable ? listeners : {})}
      data-lead={lead.id}
      className={cn(cardClass, "touch-manipulation", isDragging && "opacity-40")}
      style={{ borderLeftColor: getStage(lead.status).dot }}
    >
      <CardBody {...props} handle={handle} />
    </li>
  );
}

/** The lifted copy under the pointer while dragging (2 px lift, a shadow). */
export function BoardCardOverlay(props: Omit<BoardCardProps, "draggable">) {
  return (
    <div aria-hidden className={cn(cardClass, "pointer-events-none -translate-y-0.5 cursor-grabbing shadow-lg")} style={{ borderLeftColor: getStage(props.lead.status).dot }}>
      <CardBody {...props} />
    </div>
  );
}
