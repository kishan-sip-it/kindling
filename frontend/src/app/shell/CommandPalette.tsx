// Command palette (spec §7.0): ⌘K / Ctrl-K or the "kindling:palette" event.
// Searches leads (GET /api/leads?q=) and lists commands: go to a screen, new
// lead / task, import (admins) and, on a lead page, "Assign to me".
import * as Dialog from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { Command } from "cmdk";
import { ArrowRight, Keyboard, ListChecks, Rows3, Search, Upload, UserCheck } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useMatch } from "react-router-dom";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import { stageLabel } from "../../lib/stages";
import type { LeadDetail, LeadListResponse } from "../../lib/types";
import { useMe } from "../../lib/useMe";
import { useShortcuts } from "../../lib/useShortcuts";
import { useAssign } from "../../features/leads/leadMutations";
import { PALETTE_EVENT, useShellActions } from "./useShellActions";

const SEARCH_DEBOUNCE_MS = 200;

interface Entry {
  id: string;
  label: string;
  icon: ReactNode;
  run: () => void;
}

const icon = (I: typeof Search) => <I aria-hidden className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} />;

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

const itemClass =
  "flex min-h-[44px] cursor-pointer items-center gap-3 rounded-ctl px-3 text-base text-ink md:min-h-10 data-[selected=true]:bg-sunken";
const groupClass =
  "[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-ink-3";

export function CommandPalette() {
  const { data: me } = useMe();
  const actions = useShellActions();
  const assign = useAssign();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const term = useDebounced(query.trim(), SEARCH_DEBOUNCE_MS);

  useShortcuts({ "mod+k": () => setOpen((v) => !v) });
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(PALETTE_EVENT, show);
    return () => window.removeEventListener(PALETTE_EVENT, show);
  }, []);
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const match = useMatch("/leads/:id");
  const leadId = match && !["new", "import"].includes(match.params.id ?? "") ? match.params.id! : null;
  // Read-only view of the lead page's cache; the palette never fetches the lead itself.
  const { data: lead } = useQuery({
    queryKey: qk.lead(leadId ?? ""),
    queryFn: () => api.get<LeadDetail>(`/api/leads/${leadId}`),
    enabled: false,
  });

  const search = useQuery({
    queryKey: qk.leads({ q: term }),
    queryFn: () => api.get<LeadListResponse>("/api/leads", { q: term }),
    enabled: open && term.length >= 2,
    staleTime: 30_000,
  });
  const leads = term.length >= 2 ? (search.data?.items ?? []).slice(0, 8) : [];
  const mode = me?.workspace.settings.stage_label_mode ?? "themed";

  const close = () => setOpen(false);
  const go = (to: string) => () => actions.navigate(to);
  const isAdmin = me?.role === "admin";

  const leadActions: Entry[] = [];
  if (lead && me && lead.assigned_to_id !== me.id) {
    leadActions.push({
      id: "assign-me",
      label: "Assign to me",
      icon: icon(UserCheck),
      run: () => assign.mutate({ lead, assignee: { id: me.id, full_name: me.full_name } }),
    });
  }
  const commands: Entry[] = [
    { id: "new-lead", label: "New lead", icon: icon(Rows3), run: actions.newLead },
    { id: "new-task", label: "New task", icon: icon(ListChecks), run: actions.newTask },
    ...(isAdmin ? [{ id: "import", label: "Import CSV", icon: icon(Upload), run: actions.importCsv }] : []),
    { id: "go-today", label: "Go to Today", icon: icon(ArrowRight), run: go("/today") },
    { id: "go-leads", label: "Go to Leads", icon: icon(ArrowRight), run: go("/leads") },
    { id: "go-board", label: "Go to Board", icon: icon(ArrowRight), run: go("/board") },
    { id: "go-tasks", label: "Go to Tasks", icon: icon(ArrowRight), run: go("/tasks") },
    { id: "go-reports", label: "Go to Reports", icon: icon(ArrowRight), run: go("/reports") },
    ...(isAdmin ? [{ id: "go-team", label: "Go to Team", icon: icon(ArrowRight), run: go("/team") }] : []),
    { id: "go-settings", label: "Go to Settings", icon: icon(ArrowRight), run: go("/settings/account") },
    { id: "shortcuts", label: "Keyboard shortcuts", icon: icon(Keyboard), run: actions.openShortcuts },
  ];
  const needle = query.trim().toLowerCase();
  const matches = (e: Entry) => !needle || e.label.toLowerCase().includes(needle);
  const shownLeadActions = leadActions.filter(matches);
  const shownCommands = commands.filter(matches);
  const run = (fn: () => void) => () => {
    close();
    fn();
  };

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--scrim)]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="pop fixed inset-x-0 top-0 z-50 flex max-h-dvh flex-col overflow-hidden border-line bg-surface md:inset-x-auto md:left-1/2 md:top-[12vh] md:max-h-[70vh] md:w-[min(640px,calc(100vw-48px))] md:-translate-x-1/2 md:rounded-card md:border"
        >
          <Dialog.Title className="sr-only">Command palette</Dialog.Title>
          <Command shouldFilter={false} label="Search leads and commands" loop className="flex min-h-0 flex-col">
            <div className="flex items-center gap-2 border-b border-line px-3">
              {icon(Search)}
              <Command.Input
                value={query}
                onValueChange={setQuery}
                placeholder="Search leads or type a command"
                className="min-h-[52px] flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
              />
            </div>
            <Command.List className="min-h-0 flex-1 overflow-y-auto p-2">
              {search.isFetching && leads.length === 0 && <Command.Loading>Searching…</Command.Loading>}
              {!search.isFetching && shownCommands.length + shownLeadActions.length + leads.length === 0 && (
                <Command.Empty className="px-3 py-4 text-sm text-ink-2">No leads or commands match "{query.trim()}".</Command.Empty>
              )}
              {leads.length > 0 && (
                <Command.Group heading="Leads" className={groupClass}>
                  {leads.map((l) => (
                    <Command.Item key={l.id} value={`lead-${l.id}`} onSelect={run(go(`/leads/${l.id}`))} className={itemClass}>
                      <span className="size-2 shrink-0 rounded-full" style={{ background: `var(--stage-${l.status}-dot)` }} aria-hidden />
                      <span className="min-w-0 flex-1 truncate">
                        {l.name}
                        {l.company && <span className="text-ink-3"> · {l.company}</span>}
                      </span>
                      <span className="text-xs text-ink-3">{stageLabel(l.status, mode)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {shownLeadActions.length > 0 && (
                <Command.Group heading={lead?.name ?? "This lead"} className={groupClass}>
                  {shownLeadActions.map((e) => (
                    <Command.Item key={e.id} value={e.id} onSelect={run(e.run)} className={itemClass}>
                      {e.icon}
                      {e.label}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              {shownCommands.length > 0 && (
                <Command.Group heading="Commands" className={groupClass}>
                  {shownCommands.map((e) => (
                    <Command.Item key={e.id} value={e.id} onSelect={run(e.run)} className={itemClass}>
                      {e.icon}
                      {e.label}
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
