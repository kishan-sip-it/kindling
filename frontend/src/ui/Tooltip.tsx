import * as RT from "@radix-ui/react-tooltip";
import type { ReactNode } from "react";

export const TooltipProvider = RT.Provider;

/** Radix tooltip; wrap the app in <TooltipProvider delayDuration={300}>. */
export function Tooltip({ content, children, side = "top" }: { content: ReactNode; children: ReactNode; side?: RT.TooltipContentProps["side"] }) {
  if (content === null || content === undefined || content === "") return <>{children}</>;
  return (
    <RT.Root>
      <RT.Trigger asChild>{children}</RT.Trigger>
      <RT.Portal>
        <RT.Content
          side={side}
          sideOffset={6}
          className="pop z-50 rounded-ctl bg-ink px-2 py-1 text-xs text-bg"
        >
          {content}
        </RT.Content>
      </RT.Portal>
    </RT.Root>
  );
}
