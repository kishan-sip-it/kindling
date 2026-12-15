// Leads filter bar (spec §7.5): search, Stage (multi), Owner, Tag, Source and
// "More filters" (value, created, close before). Below 768 everything but the
// search sits in a bottom sheet. All of it lives in the URL.
import * as RP from "@radix-ui/react-popover";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import { STAGES, stageLabel } from "../../lib/stages";
import type { LeadFilters, LeadSort, StageKey, Tag } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { useUrlFilters } from "../../lib/useUrlFilters";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Sheet } from "../../ui/Sheet";
import { StageDot } from "../../ui/StagePill";
import { TextInput, controlClass } from "../../ui/TextInput";
import { SOURCE_OPTIONS, useTeam } from "./NewLeadDialog";
import { SEARCH_EVENT } from "../../app/shell/useShellActions";
import { useSearchBox } from "./useSearchBox";

export function useTags() {
  return useQuery({ queryKey: qk.tags(), queryFn: () => api.get<Tag[]>("/api/tags"), staleTime: 60_000 });
}

export const SORT_OPTIONS: Array<{ value: LeadSort; label: string }> = [
  { value: "-created_at", label: "Newest first" },
  { value: "created_at", label: "Oldest first" },
  { value: "-value", label: "Highest value" },
  { value: "value", label: "Lowest value" },
  { value: "-last_activity_at", label: "Recently active" },
  { value: "last_activity_at", label: "Least recently active" },
  { value: "next_due", label: "Next step due" },
  { value: "name", label: "Name A–Z" },
];

const MORE_KEYS = ["value_min", "value_max", "created_from", "created_to", "close_before"] as const;

function useOwnerOptions() {
  const me = useSignedInMe();
  const team = useTeam().data ?? [];
  return [
    { value: "", label: "Anyone" },
    { value: "me", label: "Me" },
    { value: "none", label: "Unassigned" },
    ...team.filter((u) => u.is_active && u.id !== me.id).map((u) => ({ value: u.id, label: u.full_name })),
  ];
}

function SearchBox({ className }: { className?: string }) {
  const [value, setValue] = useSearchBox();
  const [input, setInput] = useState<HTMLInputElement | null>(null);

  // "/" and the top-bar search focus this box (spec §7.0).
  useEffect(() => {
    const focus = () => input?.focus();
    window.addEventListener(SEARCH_EVENT, focus);
    return () => window.removeEventListener(SEARCH_EVENT, focus);
  }, [input]);

  return (
    <Field label="Search" className={className}>
      {(c) => (
        <div className="relative">
          <Search aria-hidden strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
          <TextInput
            {...c}
            ref={setInput}
            type="search"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="Name, email, company or phone"
            className="pl-9"
            enterKeyHint="search"
          />
        </div>
      )}
    </Field>
  );
}

function StageChecks({ value, onChange }: { value: StageKey[]; onChange: (next: StageKey[]) => void }) {
  const me = useSignedInMe();
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="sr-only">Stage</legend>
      {STAGES.map((s) => (
        <label key={s.key} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-ctl px-2 text-base hover:bg-sunken md:min-h-9">
          <input
            type="checkbox"
            className="size-4 accent-[var(--ember)]"
            checked={value.includes(s.key)}
            onChange={(e) => onChange(e.target.checked ? [...value, s.key] : value.filter((k) => k !== s.key))}
          />
          <StageDot stage={s.key} />
          {stageLabel(s.key, mode)}
        </label>
      ))}
    </fieldset>
  );
}

function stageSummary(value: StageKey[], mode: "themed" | "plain"): string {
  if (!value.length) return "Any stage";
  if (value.length <= 2) return value.map((k) => stageLabel(k, mode)).join(", ");
  return `${value.length} stages`;
}

function StagePopover({ filters, update }: { filters: LeadFilters; update: (n: Partial<LeadFilters>) => void }) {
  const me = useSignedInMe();
  const value = filters.status ?? [];
  return (
    <div className="flex flex-col gap-1.5">
      <span id="stage-filter-label" className="text-sm font-semibold text-ink">
        Stage
      </span>
      <RP.Root>
        <RP.Trigger
          aria-labelledby="stage-filter-label stage-filter-value"
          className={cn(controlClass, "flex min-h-[44px] w-44 items-center justify-between gap-2 text-left md:min-h-9")}
        >
          <span id="stage-filter-value" className="truncate">
            {stageSummary(value, me.workspace.settings.stage_label_mode ?? "themed")}
          </span>
          <ChevronDown aria-hidden strokeWidth={1.75} className="size-4 shrink-0 text-ink-3" />
        </RP.Trigger>
        <RP.Portal>
          <RP.Content align="start" sideOffset={6} className="pop z-50 w-56 rounded-card border border-line bg-surface p-1">
            <StageChecks value={value} onChange={(next) => update({ status: next })} />
          </RP.Content>
        </RP.Portal>
      </RP.Root>
    </div>
  );
}

function OwnerSelect({ filters, update, className }: { filters: LeadFilters; update: (n: Partial<LeadFilters>) => void; className?: string }) {
  const options = useOwnerOptions();
  return (
    <Field label="Owner" className={className}>
      {(c) => <Select {...c} value={filters.owner ?? ""} onChange={(e) => update({ owner: e.target.value || undefined })} options={options} />}
    </Field>
  );
}

function TagSelect({ filters, update, className }: { filters: LeadFilters; update: (n: Partial<LeadFilters>) => void; className?: string }) {
  const tags = useTags().data ?? [];
  const current = filters.tag?.[0] ?? "";
  return (
    <Field label="Tag" className={className}>
      {(c) => (
        <Select
          {...c}
          value={current}
          onChange={(e) => update({ tag: e.target.value ? [e.target.value] : [] })}
          options={[
            { value: "", label: "Any tag" },
            ...tags.map((t) => ({ value: t.id, label: t.name })),
            ...(current && !tags.some((t) => t.id === current) ? [{ value: current, label: "Selected tag" }] : []),
          ]}
        />
      )}
    </Field>
  );
}

function SourceSelect({ filters, update, className }: { filters: LeadFilters; update: (n: Partial<LeadFilters>) => void; className?: string }) {
  return (
    <Field label="Source" className={className}>
      {(c) => (
        <Select
          {...c}
          value={filters.source ?? ""}
          onChange={(e) => update({ source: e.target.value || undefined })}
          options={[{ value: "", label: "Any source" }, ...SOURCE_OPTIONS]}
        />
      )}
    </Field>
  );
}

type MoreValues = Record<(typeof MORE_KEYS)[number], string>;

function toMore(filters: LeadFilters): MoreValues {
  return {
    value_min: filters.value_min?.toString() ?? "",
    value_max: filters.value_max?.toString() ?? "",
    created_from: filters.created_from ?? "",
    created_to: filters.created_to ?? "",
    close_before: filters.close_before ?? "",
  };
}

function fromMore(v: MoreValues): Partial<LeadFilters> {
  const num = (s: string) => {
    const n = Number(s.replace(/[,\s]/g, ""));
    return s.trim() && Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  return {
    value_min: num(v.value_min),
    value_max: num(v.value_max),
    created_from: v.created_from || undefined,
    created_to: v.created_to || undefined,
    close_before: v.close_before || undefined,
  };
}

function MoreFields({ values, onChange }: { values: MoreValues; onChange: (v: MoreValues) => void }) {
  const me = useSignedInMe();
  const currency = me.workspace.settings.currency ?? "INR";
  const set = (key: keyof MoreValues) => (e: { target: { value: string } }) => onChange({ ...values, [key]: e.target.value });
  return (
    <div className="grid grid-cols-2 gap-3">
      <Field label={`Value from (${currency})`}>{(c) => <TextInput {...c} inputMode="decimal" className="num" value={values.value_min} onChange={set("value_min")} />}</Field>
      <Field label={`Value up to (${currency})`}>{(c) => <TextInput {...c} inputMode="decimal" className="num" value={values.value_max} onChange={set("value_max")} />}</Field>
      <Field label="Created from">{(c) => <TextInput {...c} type="date" value={values.created_from} onChange={set("created_from")} />}</Field>
      <Field label="Created to">{(c) => <TextInput {...c} type="date" value={values.created_to} onChange={set("created_to")} />}</Field>
      <Field label="Expected close before" className="col-span-2">
        {(c) => <TextInput {...c} type="date" value={values.close_before} onChange={set("close_before")} />}
      </Field>
    </div>
  );
}

function countMore(filters: LeadFilters): number {
  return MORE_KEYS.filter((k) => filters[k] !== undefined).length;
}

function SheetButton({ label, count, onClick, icon }: { label: string; count: number; onClick: () => void; icon?: ReactNode }) {
  return (
    <Button onClick={onClick} icon={icon} aria-haspopup="dialog">
      {label}
      {count > 0 && <span className="num rounded-full bg-ember px-1.5 text-xs text-ember-ink">{count}</span>}
    </Button>
  );
}

/** Desktop (≥768) filter row. */
export function FilterBar() {
  const [filters, update] = useUrlFilters();
  const [moreOpen, setMoreOpen] = useState(false);
  const [more, setMore] = useState<MoreValues>(() => toMore(filters));
  const moreCount = countMore(filters);

  return (
    <div className="flex flex-wrap items-end gap-3">
      <SearchBox className="w-full min-w-[220px] flex-1 lg:max-w-[360px] xl:max-w-none xl:flex-[2]" />
      <StagePopover filters={filters} update={update} />
      <OwnerSelect filters={filters} update={update} className="w-40" />
      <TagSelect filters={filters} update={update} className="w-40" />
      <SourceSelect filters={filters} update={update} className="w-40" />
      <SheetButton
        label="More filters"
        count={moreCount}
        icon={<SlidersHorizontal aria-hidden className="size-4" strokeWidth={1.75} />}
        onClick={() => {
          setMore(toMore(filters));
          setMoreOpen(true);
        }}
      />
      <Sheet
        open={moreOpen}
        onOpenChange={setMoreOpen}
        title="More filters"
        side="right"
        footer={
          <>
            <Button variant="ghost" onClick={() => setMore(toMore({}))}>
              Reset
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                update(fromMore(more));
                setMoreOpen(false);
              }}
            >
              Apply
            </Button>
          </>
        }
      >
        <MoreFields values={more} onChange={setMore} />
      </Sheet>
    </div>
  );
}

/** Mobile (<768): search plus a "Filters" bottom sheet with everything else. */
export function MobileFilterBar() {
  const [filters, update] = useUrlFilters();
  const me = useSignedInMe();
  const mode = me.workspace.settings.stage_label_mode ?? "themed";
  const [open, setOpen] = useState(false);
  const [more, setMore] = useState<MoreValues>(() => toMore(filters));
  const active = (filters.status?.length ?? 0) + (filters.owner ? 1 : 0) + (filters.tag?.length ? 1 : 0) + (filters.source ? 1 : 0) + countMore(filters);

  const chips: Array<{ label: string; clear: Partial<LeadFilters> }> = [
    ...(filters.status ?? []).map((k) => ({ label: stageLabel(k, mode), clear: { status: (filters.status ?? []).filter((s) => s !== k) } })),
    ...(filters.source ? [{ label: SOURCE_OPTIONS.find((o) => o.value === filters.source)?.label ?? filters.source, clear: { source: undefined } }] : []),
    ...(countMore(filters) ? [{ label: "More filters", clear: fromMore(toMore({})) }] : []),
  ];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-end gap-2">
        <SearchBox className="min-w-0 flex-1" />
        <SheetButton
          label="Filters"
          count={active}
          icon={<SlidersHorizontal aria-hidden className="size-4" strokeWidth={1.75} />}
          onClick={() => {
            setMore(toMore(filters));
            setOpen(true);
          }}
        />
      </div>
      {chips.length > 0 && (
        <ul aria-label="Active filters" className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4">
          {chips.map((chip) => (
            <li key={chip.label} className="shrink-0">
              <button
                type="button"
                onClick={() => update(chip.clear)}
                className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-line bg-surface px-3 text-sm text-ink"
                aria-label={`Remove filter ${chip.label}`}
              >
                {chip.label}
                <X aria-hidden className="size-3.5 text-ink-3" strokeWidth={1.75} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title="Filters"
        side="bottom"
        footer={
          <Button
            variant="primary"
            className="w-full"
            onClick={() => {
              update(fromMore(more));
              setOpen(false);
            }}
          >
            Show leads
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <div>
            <p className="mb-1.5 text-sm font-semibold text-ink">Stage</p>
            <StageChecks value={filters.status ?? []} onChange={(next) => update({ status: next })} />
          </div>
          <OwnerSelect filters={filters} update={update} />
          <TagSelect filters={filters} update={update} />
          <SourceSelect filters={filters} update={update} />
          <Field label="Sort">
            {(c) => (
              <Select {...c} value={filters.sort ?? "-created_at"} onChange={(e) => update({ sort: e.target.value as LeadSort })} options={SORT_OPTIONS} />
            )}
          </Field>
          <MoreFields values={more} onChange={setMore} />
        </div>
      </Sheet>
    </div>
  );
}
