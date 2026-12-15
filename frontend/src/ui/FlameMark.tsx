import { cn } from "./cn";

/** The Kindling flame mark: an ink tile with a two-arc teardrop and an ember inner flame (spec §9). */
export function FlameMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn("size-7 shrink-0", className)}>
      <rect width="32" height="32" rx="7" fill="#1F1A17" />
      <path d="M16 4.5c3.6 4 8.5 8.7 8.5 14.3a8.5 8.5 0 0 1-17 0C7.5 13.2 12.4 8.5 16 4.5Z" fill="#F7F4EF" />
      <path d="M16 13.5c1.9 2.2 4.4 4.6 4.4 7.6a4.4 4.4 0 0 1-8.8 0c0-3 2.5-5.4 4.4-7.6Z" fill="#C2410C" />
    </svg>
  );
}
