// One Today section: title with count, optional actions, a body, and "View
// all (n)" when the list is capped (spec §7.4). Below 768 it collapses.
import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "../../ui/cn";

export function Section({
  title,
  count,
  shown,
  viewAll,
  actions,
  children,
  className,
}: {
  title: string;
  count: number;
  /** Items rendered; "View all (count)" shows when count is larger. */
  shown: number;
  viewAll?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(true);
  return (
    <section aria-labelledby={`${id}-title`} className={cn("flex min-w-0 flex-col rounded-card border border-line bg-surface", className)}>
      <header className="flex min-h-12 items-center gap-2 border-b border-line px-4 py-2 max-md:px-3">
        <h2 id={`${id}-title`} className="flex min-w-0 flex-1 items-baseline gap-2 text-md font-semibold text-ink">
          <span className="truncate">{title}</span>
          <span className="num text-sm font-normal text-ink-3">{count}</span>
        </h2>
        {actions}
        <button
          type="button"
          className="-mr-2 flex size-11 items-center justify-center rounded-ctl text-ink-2 hover:bg-sunken md:hidden"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
          onClick={() => setOpen((o) => !o)}
        >
          <ChevronDown aria-hidden strokeWidth={1.75} className={cn("size-5 transition-transform", !open && "-rotate-90")} />
        </button>
      </header>
      <div id={`${id}-body`} className={cn("flex flex-col", !open && "max-md:hidden")}>
        {children}
        {viewAll && count > shown && (
          <Link to={viewAll} className="border-t border-line px-4 py-3 text-sm font-semibold text-ember hover:underline max-md:px-3">
            View all ({count})
          </Link>
        )}
      </div>
    </section>
  );
}

/** A list row: 44 px minimum, card padding. */
export const rowClass = "flex min-h-11 items-center gap-3 border-b border-line px-4 py-2 last:border-b-0 max-md:px-3";

export function SectionEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-5 max-md:px-3">
      <p className="text-base text-ink-2">{children}</p>
      {action}
    </div>
  );
}
