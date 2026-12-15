// A 2 px ember line under the top bar while any request runs longer than 2 s (spec §7.0).
import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { cn } from "../../ui/cn";

export const PROGRESS_DELAY_MS = 2000;

export function ProgressLine({ className }: { className?: string }) {
  const busy = useIsFetching() + useIsMutating() > 0;
  const [shown, setShown] = useState(false);

  useEffect(() => {
    if (!busy) {
      setShown(false);
      return;
    }
    const id = window.setTimeout(() => setShown(true), PROGRESS_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [busy]);

  return (
    <div aria-hidden className={cn("pointer-events-none sticky z-30 h-0 overflow-visible", className)}>
      {shown && (
        <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden" data-testid="progress-line">
          <div className="animate-progress h-full w-2/5 bg-ember" />
        </div>
      )}
    </div>
  );
}
