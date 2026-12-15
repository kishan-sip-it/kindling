// Reports header controls (spec §7.9): range (This month, Last 30 days, This
// quarter, Custom) and owner, all kept in the URL.
import { addDays } from "../../lib/dates";
import { Field } from "../../ui/Field";
import { Select, type SelectOption } from "../../ui/Select";
import { TextInput } from "../../ui/TextInput";

export type RangeKey = "this_month" | "last_30" | "this_quarter" | "custom";

export const RANGE_OPTIONS: SelectOption[] = [
  { value: "this_month", label: "This month" },
  { value: "last_30", label: "Last 30 days" },
  { value: "this_quarter", label: "This quarter" },
  { value: "custom", label: "Custom" },
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function lastDayOfMonth(year: number, month: number): string {
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

/** The inclusive from/to dates of a range, given today's local date. */
export function rangeDates(range: RangeKey, today: string, custom: { from?: string | null; to?: string | null } = {}): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const pad = (n: number) => String(n).padStart(2, "0");
  switch (range) {
    case "last_30":
      return { from: addDays(today, -29), to: today };
    case "this_quarter": {
      const first = Math.floor((m - 1) / 3) * 3 + 1;
      return { from: `${y}-${pad(first)}-01`, to: lastDayOfMonth(y, first + 2) };
    }
    case "custom": {
      const from = custom.from && ISO_DATE.test(custom.from) ? custom.from : null;
      const to = custom.to && ISO_DATE.test(custom.to) ? custom.to : null;
      if (from && to && from <= to) return { from, to };
      if (from) return { from, to: from > today ? from : today };
      break;
    }
  }
  return { from: `${y}-${pad(m)}-01`, to: lastDayOfMonth(y, m) };
}

export function RangePicker({
  range,
  from,
  to,
  owner,
  ownerOptions,
  onChange,
}: {
  range: RangeKey;
  from: string;
  to: string;
  owner: string;
  ownerOptions: SelectOption[];
  onChange: (next: Record<string, string | null>) => void;
}) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Range" className="w-full sm:w-44">
        {(c) => (
          <Select
            {...c}
            value={range}
            options={RANGE_OPTIONS}
            onChange={(e) => {
              const next = e.target.value as RangeKey;
              onChange(next === "custom" ? { range: next, from, to } : { range: next === "this_month" ? null : next, from: null, to: null });
            }}
          />
        )}
      </Field>
      {range === "custom" && (
        <>
          <Field label="From" className="w-[calc(50%-6px)] sm:w-40">
            {(c) => <TextInput {...c} type="date" value={from} max={to} onChange={(e) => e.target.value && onChange({ from: e.target.value })} />}
          </Field>
          <Field label="To" className="w-[calc(50%-6px)] sm:w-40">
            {(c) => <TextInput {...c} type="date" value={to} min={from} onChange={(e) => e.target.value && onChange({ to: e.target.value })} />}
          </Field>
        </>
      )}
      <Field label="Owner" className="w-full sm:w-48">
        {(c) => <Select {...c} value={owner} options={ownerOptions} onChange={(e) => onChange({ owner: e.target.value || null })} />}
      </Field>
    </div>
  );
}
