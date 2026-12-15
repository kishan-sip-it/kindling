// Leads `/leads` (spec §7.5). 390: cards, filters in a sheet, "Select" mode
// with a bottom bulk bar, "Load more". 1366: full-width table, 50 per page.
// ≥1600: table + 440 px right pane anchored to the right edge (preview of the
// picked row, else a summary of the filter). Filters, view and picked row all
// live in the URL.
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Ellipsis, Plus, Upload, Download } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { LeadFilters, LeadListResponse, LeadSort, Workspace } from "../../lib/types";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/useMediaQuery";
import { useSignedInMe } from "../../lib/useMe";
import { isLayerOpen, useShortcuts } from "../../lib/useShortcuts";
import { leadFiltersToParams, useUrlFilters } from "../../lib/useUrlFilters";
import { Button } from "../../ui/Button";
import { EmptyState } from "../../ui/EmptyState";
import { IconButton } from "../../ui/IconButton";
import { Menu, type MenuEntry } from "../../ui/Menu";
import { Skeleton } from "../../ui/Skeleton";
import { useHideFab } from "../../app/shell/fab";
import { BulkBar } from "./BulkBar";
import { FilterBar, MobileFilterBar } from "./FilterBar";
import { LeadCards } from "./LeadCards";
import { useBulk } from "./leadMutations";
import { LeadsTable } from "./LeadsTable";
import { PAGE_SIZE, exportHref, fetchLeads, hasFilters, viewFilters } from "./listing";
import { NewLeadDialog } from "./NewLeadDialog";
import { PreviewPane } from "./PreviewPane";
import { ViewTabs } from "./ViewTabs";

export const WIDE_QUERY = "(min-width: 1600px)";

function useLeadList(filters: LeadFilters, desktop: boolean) {
  const paged = useQuery({
    queryKey: qk.leads(filters),
    queryFn: () => fetchLeads(filters),
    placeholderData: keepPreviousData,
    enabled: desktop,
  });
  const base = viewFilters(filters);
  const more = useInfiniteQuery({
    queryKey: [...qk.leads(base), "more"],
    queryFn: ({ pageParam }) => fetchLeads(base, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: LeadListResponse) => (last.page * last.page_size < last.total ? last.page + 1 : undefined),
    enabled: !desktop,
  });
  if (desktop) {
    return { leads: paged.data?.items ?? [], first: paged.data, pending: paged.isPending, error: paged.isError, more: null };
  }
  return {
    leads: more.data?.pages.flatMap((p) => p.items) ?? [],
    first: more.data?.pages[0],
    pending: more.isPending,
    error: more.isError,
    more,
  };
}

function TableSkeleton() {
  return (
    <div className="rounded-card border border-line bg-surface p-4">
      <Skeleton lines={8} className="h-7" />
    </div>
  );
}

export function LeadsPage({ newLead = false }: { newLead?: boolean }) {
  const me = useSignedInMe();
  const navigate = useNavigate();
  const location = useLocation();
  const client = useQueryClient();
  const [filters, update] = useUrlFilters();
  const [params, setParams] = useSearchParams();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const wide = useMediaQuery(WIDE_QUERY);
  const savedId = params.get("sv");
  const activeId = params.get("lead");
  const bulk = useBulk();
  const settings = me.workspace.settings;
  const currency = settings.currency ?? "INR";
  const mode = settings.stage_label_mode ?? "themed";
  const isAdmin = me.role === "admin";
  const canExport = isAdmin || !!settings.members_can_export;
  const shortcutsOn = me.prefs?.shortcuts !== false;

  const { leads, first, pending, error, more } = useLeadList(filters, desktop);
  const total = first?.total;
  const page = filters.page ?? 1;

  // Selection: cleared whenever the filter changes.
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [selecting, setSelecting] = useState(false);
  const anchor = useRef<string | null>(null);
  const filterKey = leadFiltersToParams(viewFilters(filters)).toString() + (desktop ? `#${page}` : "");
  useEffect(() => {
    setSelected(new Set());
    anchor.current = null;
  }, [filterKey]);

  const ids = useMemo(() => leads.map((l) => l.id), [leads]);
  const selectedIds = ids.filter((id) => selected.has(id));

  const toggle = useCallback(
    (id: string, range: boolean) => {
      setSelected((prev) => {
        const next = new Set(prev);
        const from = anchor.current ? ids.indexOf(anchor.current) : -1;
        const to = ids.indexOf(id);
        if (range && from >= 0 && to >= 0 && from !== to) {
          const [lo, hi] = from < to ? [from, to] : [to, from];
          ids.slice(lo, hi + 1).forEach((x) => next.add(x));
        } else if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      });
      anchor.current = id;
    },
    [ids],
  );

  // The phone bulk bar takes the bottom edge, so the "+" steps aside.
  const phoneBar = !desktop && selecting;
  useHideFab(phoneBar);

  const toggleAll = useCallback((checked: boolean) => setSelected(checked ? new Set(ids) : new Set()), [ids]);
  const clearSelection = useCallback(() => {
    setSelected(new Set());
    setSelecting(false);
  }, []);

  const setParam = useCallback(
    (key: string, value: string | null) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const applyView = useCallback(
    (next: LeadFilters, sv: string | null) => {
      const out = leadFiltersToParams(next);
      if (sv) out.set("sv", sv);
      setParams(out);
    },
    [setParams],
  );

  // j / k move the picked row, x selects it, Enter opens it (spec §7.0).
  const move = useCallback(
    (delta: number) => {
      if (!ids.length) return;
      const at = activeId ? ids.indexOf(activeId) : -1;
      const next = ids[Math.min(ids.length - 1, Math.max(0, at < 0 ? 0 : at + delta))];
      setParam("lead", next);
      requestAnimationFrame(() => document.querySelector("tr[data-active]")?.scrollIntoView({ block: "nearest" }));
    },
    [activeId, ids, setParam],
  );
  useShortcuts(
    { j: () => move(1), k: () => move(-1), x: () => activeId && toggle(activeId, false) },
    { enabled: shortcutsOn && !newLead },
  );
  useEffect(() => {
    if (!shortcutsOn || newLead) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented || !activeId || isLayerOpen()) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("a, button, input, textarea, select, [contenteditable], [role=dialog]")) return;
      navigate(`/leads/${activeId}`);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [activeId, navigate, newLead, shortcutsOn]);

  const openNew = () => navigate({ pathname: "/leads/new", search: location.search });
  const closeNew = (open: boolean) => {
    if (!open) navigate({ pathname: "/leads", search: location.search });
  };

  async function copyFormLink() {
    try {
      const ws = await client.fetchQuery({ queryKey: qk.workspace(), queryFn: () => api.get<Workspace>("/api/workspace") });
      const url = ws.public_form_key ? `${window.location.origin}/f/${ws.public_form_key}` : `${window.location.origin}/contact`;
      await navigator.clipboard.writeText(url);
      toast("Form link copied");
    } catch {
      toast.error("Couldn't copy the link. Find it in Settings, Capture form.");
    }
  }

  const headerMenu: MenuEntry[] = [
    ...(isAdmin ? [{ label: "Import CSV", icon: <Upload aria-hidden className="size-4" strokeWidth={1.75} />, onSelect: () => navigate("/leads/import") }] : []),
    ...(canExport ? [{ label: "Export CSV", icon: <Download aria-hidden className="size-4" strokeWidth={1.75} />, href: exportHref(filters), download: true }] : []),
  ];

  const filtered = hasFilters(filters);
  const start = total ? (page - 1) * PAGE_SIZE + 1 : 0;
  const end = total ? Math.min(total, (page - 1) * PAGE_SIZE + leads.length) : 0;
  const lastPage = total ? Math.max(1, Math.ceil(total / PAGE_SIZE)) : 1;

  let body;
  if (pending) {
    body = desktop ? <TableSkeleton /> : <Skeleton lines={6} className="h-20" />;
  } else if (error) {
    body = (
      <EmptyState
        title="Couldn't load leads."
        body="Check your connection and try again."
        action={<Button onClick={() => client.invalidateQueries({ queryKey: qk.leads() })}>Try again</Button>}
      />
    );
  } else if (!leads.length) {
    body = filtered ? (
      <EmptyState title="No leads match these filters." action={<Button onClick={() => applyView({}, null)}>Clear filters</Button>} />
    ) : (
      <EmptyState
        title="No leads yet. Share your form or add one by hand."
        action={
          <>
            <Button variant="primary" onClick={openNew}>
              Add a lead
            </Button>
            {isAdmin && <Button onClick={copyFormLink}>Copy form link</Button>}
          </>
        }
      />
    );
  } else if (desktop) {
    body = (
      <LeadsTable
        leads={leads}
        selected={selected}
        onToggle={toggle}
        onToggleAll={toggleAll}
        activeId={activeId}
        onActivate={(id) => setParam("lead", id)}
        sort={filters.sort ?? "-created_at"}
        onSort={(sort: LeadSort) => update({ sort })}
        currency={currency}
        mode={mode}
        tz={me.timezone}
      />
    );
  } else {
    body = <LeadCards leads={leads} selecting={selecting} selected={selected} onToggle={toggle} currency={currency} tz={me.timezone} />;
  }

  const bulkBar = (layout: "inline" | "stacked", className?: string) => (
    <BulkBar
      bulk={bulk}
      ids={selectedIds}
      filters={filters}
      canExport={canExport}
      onClear={clearSelection}
      onDone={clearSelection}
      layout={layout}
      className={className}
    />
  );

  return (
    <div className="flex min-w-0 flex-1 2xl:-my-6 2xl:-mr-8">
      <section aria-labelledby="leads-title" className="flex min-w-0 flex-1 flex-col gap-4 2xl:py-6 2xl:pr-8">
        <header className="flex flex-wrap items-center gap-3">
          <h1 id="leads-title" className="font-display text-xl text-ink">
            Leads
          </h1>
          <div className="ml-auto flex items-center gap-2">
            {!desktop && leads.length > 0 && (
              <Button
                variant={selecting ? "secondary" : "ghost"}
                aria-pressed={selecting}
                onClick={() => (selecting ? clearSelection() : setSelecting(true))}
              >
                {selecting ? "Done" : "Select"}
              </Button>
            )}
            <Button variant="primary" icon={<Plus aria-hidden className="size-4" strokeWidth={2} />} onClick={openNew} className="hidden md:inline-flex">
              New lead
            </Button>
            {headerMenu.length > 0 && (
              <Menu
                label="More actions"
                align="end"
                items={headerMenu}
                trigger={<IconButton variant="secondary" label="More actions" icon={<Ellipsis aria-hidden className="size-4" strokeWidth={1.75} />} />}
              />
            )}
          </div>
        </header>

        <ViewTabs filters={filters} savedId={savedId} counts={first?.counts} onPick={applyView} />
        {desktop ? <FilterBar /> : <MobileFilterBar />}

        {desktop && (
          <div className="flex min-h-11 items-center">
            {selectedIds.length > 0 ? (
              bulkBar("inline", "sticky top-0 z-20 w-full")
            ) : (
              <p className="num text-sm text-ink-2" aria-live="polite">
                {total ? `Showing ${start}–${end} of ${total}` : pending ? "" : "Showing 0 leads"}
              </p>
            )}
          </div>
        )}

        {body}

        {desktop && total !== undefined && total > PAGE_SIZE && (
          <nav aria-label="Pages" className="flex items-center justify-end gap-2">
            <span className="num mr-2 text-sm text-ink-2">
              Page {page} of {lastPage}
            </span>
            <Button size="sm" disabled={page <= 1} onClick={() => update({ page: page - 1 })} icon={<ChevronLeft aria-hidden className="size-4" strokeWidth={1.75} />}>
              Previous
            </Button>
            <Button size="sm" disabled={page >= lastPage} onClick={() => update({ page: page + 1 })}>
              Next
              <ChevronRight aria-hidden className="size-4" strokeWidth={1.75} />
            </Button>
          </nav>
        )}

        {!desktop && more?.hasNextPage && (
          <Button onClick={() => more.fetchNextPage()} loading={more.isFetchingNextPage} className="w-full">
            Load more
          </Button>
        )}
        {!desktop && total !== undefined && leads.length > 0 && (
          <p className="num text-center text-sm text-ink-3">
            {leads.length} of {total}
          </p>
        )}
        {/* Room for the stacked bulk bar, so the last card can scroll clear of it. */}
        {phoneBar && <div aria-hidden className="h-24 shrink-0" />}
      </section>

      {wide && <PreviewPane leadId={activeId} filters={filters} total={total} onClose={() => setParam("lead", null)} />}

      {phoneBar && selectedIds.length > 0 && bulkBar("stacked", "pop fixed inset-x-2 z-40 bottom-[calc(64px+var(--safe-bottom))]")}

      <NewLeadDialog open={newLead} onOpenChange={closeNew} />
    </div>
  );
}
