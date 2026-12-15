import * as RT from "@radix-ui/react-tabs";
import type { ReactNode } from "react";
import { cn } from "./cn";

export interface TabItem {
  value: string;
  label: ReactNode;
  count?: number;
  content?: ReactNode;
}

/** Radix tabs with an ember underline on the active tab; scrolls sideways on phones. */
export function Tabs({
  items,
  value,
  onValueChange,
  label,
  className,
}: {
  items: TabItem[];
  value: string;
  onValueChange: (value: string) => void;
  label: string;
  className?: string;
}) {
  return (
    <RT.Root value={value} onValueChange={onValueChange} className={className}>
      <RT.List aria-label={label} className="scrollbar-none flex gap-1 overflow-x-auto border-b border-line">
        {items.map((t) => (
          <RT.Trigger
            key={t.value}
            value={t.value}
            // Tabs used as a view switch render no panel; an aria-controls to a missing id is invalid ARIA.
            {...(t.content === undefined ? { "aria-controls": undefined } : {})}
            className={cn(
              "-mb-px inline-flex min-h-[44px] md:min-h-9 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-base text-ink-2",
              "hover:text-ink data-[state=active]:border-ember data-[state=active]:font-semibold data-[state=active]:text-ink",
            )}
          >
            {t.label}{" "}
            {t.count !== undefined && <span className="num text-sm text-ink-3">{t.count}</span>}
          </RT.Trigger>
        ))}
      </RT.List>
      {items.map((t) =>
        t.content !== undefined ? (
          <RT.Content key={t.value} value={t.value} className="pt-4 focus-visible:outline-none">
            {t.content}
          </RT.Content>
        ) : null,
      )}
    </RT.Root>
  );
}
