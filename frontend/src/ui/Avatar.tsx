import { cn } from "./cn";

export function initials(name: string | null | undefined): string {
  const parts = (name ?? "").replace(/\(.*?\)/g, "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/** Initials in a neutral circle (no colour coding). `name` null shows a dashed "unassigned" circle. */
export function Avatar({ name, size = "md", className }: { name: string | null | undefined; size?: "sm" | "md"; className?: string }) {
  const dims = size === "sm" ? "size-6 text-[11px]" : "size-8 text-xs";
  if (!name) {
    return <span role="img" aria-label="Unassigned" className={cn("inline-block shrink-0 rounded-full border border-dashed border-ink-3", dims, className)} />;
  }
  return (
    <span
      role="img"
      aria-label={name}
      title={name}
      data-initials={initials(name)}
      // Initials come from CSS so a labelled button or link around the avatar
      // never shows text that its label lacks (WCAG 2.5.3, axe label-content-name-mismatch).
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border border-line bg-sunken font-semibold text-ink-2 before:content-[attr(data-initials)]",
        dims,
        className,
      )}
    />
  );
}
