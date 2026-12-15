import { useEffect, useState } from "react";
import { cn } from "./cn";

export const SKELETON_DELAY_MS = 150;

/** True once `ms` have passed since mount (fast responses never flash a skeleton). */
export function useDelayed(ms = SKELETON_DELAY_MS): boolean {
  const [shown, setShown] = useState(ms <= 0);
  useEffect(() => {
    if (ms <= 0) return;
    const id = window.setTimeout(() => setShown(true), ms);
    return () => window.clearTimeout(id);
  }, [ms]);
  return shown;
}

/** A placeholder block. Renders nothing for the first 150 ms (spec §7.0). */
export function Skeleton({ className, lines = 1 }: { className?: string; lines?: number }) {
  const shown = useDelayed();
  if (!shown) return null;
  return (
    <div aria-hidden className="flex flex-col gap-2">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className={cn("h-4 animate-pulse rounded-ctl bg-sunken", className)} />
      ))}
    </div>
  );
}
