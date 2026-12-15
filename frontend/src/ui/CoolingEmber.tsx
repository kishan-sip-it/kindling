import { cn } from "./cn";
import { Tooltip } from "./Tooltip";

/** The ember dims as a lead cools: opacity 100 % while recently touched, 60 %
 *  from half of stale_days, 30 % once stale_days have passed (spec §7.6). */
export function coolingLevel(lastTouchIso: string | null | undefined, staleDays: number, now: Date = new Date()) {
  if (!lastTouchIso) return null;
  const days = Math.max(0, Math.floor((now.getTime() - new Date(lastTouchIso).getTime()) / 86400000));
  if (!Number.isFinite(days)) return null;
  const opacity = days >= staleDays ? 0.3 : days >= staleDays / 2 ? 0.6 : 1;
  return { days, opacity };
}

export function coolingText(days: number): string {
  if (days === 0) return "Touched today";
  return `No touch for ${days} day${days === 1 ? "" : "s"}`;
}

export function CoolingEmber({
  lastTouchAt,
  staleDays = 7,
  now,
  className,
}: {
  lastTouchAt: string | null | undefined;
  staleDays?: number;
  now?: Date;
  className?: string;
}) {
  const level = coolingLevel(lastTouchAt, staleDays, now);
  if (!level) return null;
  const text = coolingText(level.days);
  return (
    <Tooltip content={text}>
      <span role="img" aria-label={text} className={cn("inline-flex size-4 items-center justify-center", className)}>
        <span className="size-2 rounded-full bg-ember" style={{ opacity: level.opacity }} />
      </span>
    </Tooltip>
  );
}
