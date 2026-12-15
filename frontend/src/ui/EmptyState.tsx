import type { ReactNode } from "react";
import { cn } from "./cn";

/** Empty or filtered-zero state: one line of what is true, one action. Fills its panel, no illustration. */
export function EmptyState({
  title,
  body,
  action,
  className,
}: {
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-start gap-3 rounded-card border border-dashed border-line px-4 py-6", className)}>
      <p className="text-base font-semibold text-ink">{title}</p>
      {body && <p className="max-w-[70ch] text-sm text-ink-2">{body}</p>}
      {action && <div className="flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
