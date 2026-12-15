// Workspace `/settings/workspace` (admin): name, currency, stage labels,
// "going cold" days, response SLA and whether members may export.
import { useState, type FormEvent } from "react";
import type { StageLabelMode, Workspace } from "../../lib/types";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { Skeleton } from "../../ui/Skeleton";
import { TextInput } from "../../ui/TextInput";
import { SettingsPanel, Switch } from "./SettingsLayout";
import { useSaveWorkspace, useWorkspace } from "./useWorkspace";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD"];

function WorkspaceForm({ ws }: { ws: Workspace }) {
  const save = useSaveWorkspace();
  const s = ws.settings;
  const [name, setName] = useState(ws.name);
  const [currency, setCurrency] = useState(s.currency ?? "INR");
  const [mode, setMode] = useState<StageLabelMode>(s.stage_label_mode ?? "themed");
  const [stale, setStale] = useState(String(s.stale_days ?? 7));
  const [sla, setSla] = useState(String(s.response_sla_hours ?? 4));
  const [exportOk, setExportOk] = useState(!!s.members_can_export);

  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({
      name: name.trim(),
      settings: { currency, stage_label_mode: mode, stale_days: Number(stale), response_sla_hours: Number(sla), members_can_export: exportOk },
    });
  }
  const currencies = CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES];
  return (
    <form onSubmit={submit} aria-label="Workspace" className="grid min-w-0 gap-4 xl:grid-cols-2">
      <SettingsPanel id="ws-general" title="General">
        <Field label="Workspace name">{(c) => <TextInput {...c} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Currency" hint="Deal values are shown in this currency.">
          {(c) => <Select {...c} value={currency} onChange={(e) => setCurrency(e.target.value)} options={currencies.map((v) => ({ value: v, label: v }))} />}
        </Field>
        <Field label="Stage names">
          {(c) => (
            <Select
              {...c}
              value={mode}
              onChange={(e) => setMode(e.target.value as StageLabelMode)}
              options={[
                { value: "themed", label: "Themed (Spark, Warming, Catching, Ablaze, Ash)" },
                { value: "plain", label: "Plain (New, Contacted, Qualified, Won, Lost)" },
              ]}
            />
          )}
        </Field>
      </SettingsPanel>
      <SettingsPanel id="ws-rules" title="Follow-up rules">
        <Field label="Going cold after (days)" hint="Open leads with no activity for this long show under Going cold.">
          {(c) => <TextInput {...c} type="number" min={1} max={365} inputMode="numeric" value={stale} onChange={(e) => setStale(e.target.value)} />}
        </Field>
        <Field label="Reply to new leads within (hours)" hint="Waiting leads past this time count against the response SLA.">
          {(c) => <TextInput {...c} type="number" min={1} max={168} inputMode="numeric" value={sla} onChange={(e) => setSla(e.target.value)} />}
        </Field>
        <Switch label="Members can export CSV" checked={exportOk} onChange={setExportOk} />
      </SettingsPanel>
      <div className="xl:col-span-2">
        <Button type="submit" variant="primary" disabled={save.isPending || !name.trim()}>
          Save workspace
        </Button>
      </div>
    </form>
  );
}

export function WorkspaceSettings() {
  const { data } = useWorkspace();
  if (!data) return <Skeleton lines={6} />;
  return <WorkspaceForm ws={data} />;
}
