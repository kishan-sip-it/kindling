import * as RD from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./cn";
import { IconButton } from "./IconButton";

export interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** "right": side panel (full height); "bottom": phone bottom sheet. "auto" = bottom below 768, right above. */
  side?: "right" | "bottom" | "auto";
  children?: ReactNode;
  footer?: ReactNode;
  className?: string;
}

const SIDES = {
  right: "inset-y-0 right-0 h-full w-full max-w-[480px] border-l",
  bottom: "inset-x-0 bottom-0 max-h-[90vh] w-full rounded-t-card border-t pb-safe",
  auto: "inset-x-0 bottom-0 max-h-[90vh] w-full rounded-t-card border-t pb-safe md:inset-x-auto md:inset-y-0 md:right-0 md:h-full md:max-h-none md:max-w-[480px] md:rounded-none md:border-l md:border-t-0",
};

/** A sheet (Radix dialog) anchored to an edge: filters, editors, "Move to…". */
export function Sheet({ open, onOpenChange, title, description, side = "auto", children, footer, className }: SheetProps) {
  return (
    <RD.Root open={open} onOpenChange={onOpenChange}>
      <RD.Portal>
        <RD.Overlay className="fixed inset-0 z-40 bg-ink/40" />
        <RD.Content className={cn("pop fixed z-50 flex flex-col border-line bg-surface", SIDES[side], className)}>
          <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3">
            <div>
              <RD.Title className="text-md font-semibold text-ink">{title}</RD.Title>
              {description ? (
                <RD.Description className="mt-0.5 text-sm text-ink-2">{description}</RD.Description>
              ) : (
                <RD.Description className="sr-only">{title}</RD.Description>
              )}
            </div>
            <RD.Close asChild>
              <IconButton label="Close" icon={<X className="size-4" strokeWidth={1.75} />} />
            </RD.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
          {footer && <div className="flex justify-end gap-2 border-t border-line px-4 py-3">{footer}</div>}
        </RD.Content>
      </RD.Portal>
    </RD.Root>
  );
}
