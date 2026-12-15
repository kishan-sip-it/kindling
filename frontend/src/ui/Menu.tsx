import * as RM from "@radix-ui/react-dropdown-menu";
import type { ReactNode } from "react";
import { cn } from "./cn";

export interface MenuItem {
  label: string;
  /** Runs on select. Optional when `href` is given. */
  onSelect?: () => void;
  /** Renders the item as a real link (downloads such as Export CSV). */
  href?: string;
  /** With `href`: ask the browser to download instead of navigating. */
  download?: boolean;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  shortcut?: string;
}

export type MenuEntry = MenuItem | "separator" | { heading: ReactNode };

/** A dropdown menu (Radix): arrow keys, type-ahead, Esc. `trigger` must be a focusable element. */
export function Menu({
  trigger,
  items,
  align = "start",
  side = "bottom",
  label,
}: {
  trigger: ReactNode;
  items: MenuEntry[];
  align?: RM.DropdownMenuContentProps["align"];
  side?: RM.DropdownMenuContentProps["side"];
  label?: string;
}) {
  return (
    <RM.Root>
      <RM.Trigger asChild>{trigger}</RM.Trigger>
      <RM.Portal>
        <RM.Content
          align={align}
          side={side}
          sideOffset={6}
          aria-label={label}
          className="pop z-50 min-w-[200px] rounded-card border border-line bg-surface p-1"
        >
          {items.map((entry, i) => {
            if (entry === "separator") return <RM.Separator key={i} className="my-1 h-px bg-line" />;
            if ("heading" in entry)
              return (
                <RM.Label key={i} className="px-2 py-1.5 text-xs text-ink-3">
                  {entry.heading}
                </RM.Label>
              );
            const body = (
              <>
                {entry.icon && <span className="text-ink-3">{entry.icon}</span>}
                <span className="flex-1">{entry.label}</span>
                {entry.shortcut && <span className="text-xs text-ink-3">{entry.shortcut}</span>}
              </>
            );
            return (
              <RM.Item
                key={entry.label}
                disabled={entry.disabled}
                onSelect={entry.onSelect}
                asChild={entry.href !== undefined}
                className={cn(
                  "flex min-h-[44px] md:min-h-9 cursor-pointer items-center gap-2 rounded-ctl px-2 text-base outline-none",
                  "data-[highlighted]:bg-sunken data-[disabled]:opacity-50",
                  entry.danger ? "text-danger" : "text-ink",
                )}
              >
                {entry.href !== undefined ? (
                  <a href={entry.href} download={entry.download || undefined}>
                    {body}
                  </a>
                ) : (
                  body
                )}
              </RM.Item>
            );
          })}
        </RM.Content>
      </RM.Portal>
    </RM.Root>
  );
}
