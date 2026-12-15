// Board / List switch in the Leads and Board headers (spec §7.6): the same
// filters, two layouts.
import { Columns3, List } from "lucide-react";
import { Link } from "react-router-dom";
import { leadFiltersToParams, useUrlFilters } from "../../lib/useUrlFilters";
import { cn } from "../../ui/cn";

export function BoardListToggle({ current, className }: { current: "board" | "list"; className?: string }) {
  const [filters] = useUrlFilters();
  const qs = leadFiltersToParams({ ...filters, page: undefined }).toString();
  const search = qs ? `?${qs}` : "";
  const item = (active: boolean) =>
    cn(
      "inline-flex min-h-[40px] items-center gap-1.5 rounded-[5px] px-3 text-sm md:min-h-8",
      active ? "bg-sunken font-semibold text-ink" : "text-ink-2 hover:text-ink",
    );
  return (
    <nav aria-label="Layout" className={cn("inline-flex rounded-ctl border border-line bg-surface p-0.5", className)}>
      <Link to={`/board${search}`} aria-current={current === "board" ? "page" : undefined} className={item(current === "board")}>
        <Columns3 aria-hidden className="size-4" strokeWidth={1.75} />
        Board
      </Link>
      <Link to={`/leads${search}`} aria-current={current === "list" ? "page" : undefined} className={item(current === "list")}>
        <List aria-hidden className="size-4" strokeWidth={1.75} />
        List
      </Link>
    </nav>
  );
}
