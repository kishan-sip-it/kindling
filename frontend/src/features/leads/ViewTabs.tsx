// Quick views and saved views as tabs with counts (spec §7.5). "Save view"
// appears once the filters differ from the active tab's own.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { LeadCounts, LeadFilters, SavedView } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { Tabs } from "../../ui/Tabs";
import { TextInput } from "../../ui/TextInput";
import { QUICK_VIEWS, SAVED_PREFIX, activeTab, sameFilters, savedViewFilters, viewFilters } from "./listing";

export function useSavedViews() {
  return useQuery({ queryKey: qk.views(), queryFn: () => api.get<SavedView[]>("/api/views"), staleTime: 60_000 });
}

export function ViewTabs({
  filters,
  savedId,
  counts,
  onPick,
}: {
  filters: LeadFilters;
  savedId: string | null;
  counts: LeadCounts | undefined;
  /** Replace every filter with the tab's (savedId set for a saved view). */
  onPick: (filters: LeadFilters, savedId: string | null) => void;
}) {
  const me = useSignedInMe();
  const saved = useSavedViews().data ?? [];
  const active = activeTab(filters, savedId, saved);
  const differs = !sameFilters({ ...filters, sort: undefined }, { ...active.filters, sort: undefined });
  const [saving, setSaving] = useState(false);

  const items = [
    ...QUICK_VIEWS.filter((q) => !q.adminOnly || me.role === "admin").map((q) => ({
      value: q.value,
      label: q.label,
      count: q.count && counts ? counts[q.count] : undefined,
    })),
    ...saved.map((v) => ({ value: SAVED_PREFIX + v.id, label: v.shared ? `${v.name} · shared` : v.name })),
  ];

  function pick(value: string) {
    if (value.startsWith(SAVED_PREFIX)) {
      const view = saved.find((v) => SAVED_PREFIX + v.id === value);
      if (view) onPick(savedViewFilters(view), view.id);
      return;
    }
    const quick = QUICK_VIEWS.find((q) => q.value === value);
    if (quick) onPick({ ...quick.filters, sort: filters.sort }, null);
  }

  return (
    <div className="flex min-w-0 items-end gap-2">
      <Tabs label="Views" items={items} value={active.value} onValueChange={pick} className="min-w-0 flex-1" />
      {differs && (
        <Button size="sm" variant="ghost" className="mb-1 shrink-0" icon={<Bookmark aria-hidden className="size-4" strokeWidth={1.75} />} onClick={() => setSaving(true)}>
          Save view
        </Button>
      )}
      <SaveViewDialog
        open={saving}
        onOpenChange={setSaving}
        filters={filters}
        onSaved={(view) => onPick(savedViewFilters(view), view.id)}
      />
    </div>
  );
}

function SaveViewDialog({
  open,
  onOpenChange,
  filters,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: LeadFilters;
  onSaved: (view: SavedView) => void;
}) {
  const me = useSignedInMe();
  const client = useQueryClient();
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.post<SavedView>("/api/views", { name: name.trim(), query: viewFilters(filters), shared }),
    onSuccess: (view) => {
      client.setQueryData<SavedView[]>(qk.views(), (old) => [...(old ?? []), view]);
      void client.invalidateQueries({ queryKey: qk.views() });
      toast(`Saved view "${view.name}"`);
      onOpenChange(false);
      setName("");
      setShared(false);
      onSaved(view);
    },
    onError: (e) => setError(isApiError(e) ? e.message : "Couldn't save. Check your connection and try again."),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Name the view.");
      return;
    }
    save.mutate();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Save view"
      description="Keeps these filters as a tab on Leads."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="save-view-form" loading={save.isPending}>
            Save view
          </Button>
        </>
      }
    >
      <form id="save-view-form" onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Name" error={error}>
          {(c) => (
            <TextInput
              {...c}
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
            />
          )}
        </Field>
        {me.role === "admin" && (
          <label className="flex min-h-[44px] items-center gap-2 text-base text-ink md:min-h-0">
            <input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} className="size-4 accent-[var(--ember)]" />
            Share with the team
          </label>
        )}
      </form>
    </Dialog>
  );
}
