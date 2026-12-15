// Lost reasons `/settings/lost-reasons` (admin): the choices offered when a
// lead moves to Lost. Order matters; the dialog lists them as written.
import { ArrowDown, ArrowUp, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { Skeleton } from "../../ui/Skeleton";
import { TextInput } from "../../ui/TextInput";
import { SettingsPanel } from "./SettingsLayout";
import { useSaveWorkspace, useWorkspace } from "./useWorkspace";

function Editor({ initial }: { initial: string[] }) {
  const save = useSaveWorkspace("Lost reasons saved");
  const [reasons, setReasons] = useState(initial);
  const [draft, setDraft] = useState("");
  const dirty = JSON.stringify(reasons) !== JSON.stringify(initial);

  function add(event: FormEvent) {
    event.preventDefault();
    const value = draft.trim();
    if (!value || reasons.some((r) => r.toLowerCase() === value.toLowerCase())) return;
    setReasons([...reasons, value]);
    setDraft("");
  }
  function move(i: number, by: number) {
    const next = [...reasons];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item);
    setReasons(next);
  }

  return (
    <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <SettingsPanel id="lr-list" title="Lost reasons" description="Shown when someone moves a lead to Lost. Reports group lost deals by these.">
        <ul className="rounded-card border border-line">
          {reasons.map((r, i) => (
            <li key={r} className="flex min-h-[44px] items-center gap-2 border-b border-line px-3 last:border-b-0">
              <span className="flex-1 text-base text-ink">{r}</span>
              <IconButton label={`Move ${r} up`} disabled={i === 0} onClick={() => move(i, -1)} icon={<ArrowUp className="size-4" strokeWidth={1.75} />} />
              <IconButton label={`Move ${r} down`} disabled={i === reasons.length - 1} onClick={() => move(i, 1)} icon={<ArrowDown className="size-4" strokeWidth={1.75} />} />
              <IconButton label={`Remove ${r}`} onClick={() => setReasons(reasons.filter((x) => x !== r))} icon={<X className="size-4" strokeWidth={1.75} />} />
            </li>
          ))}
        </ul>
        <Button variant="primary" className="self-start" disabled={!dirty || !reasons.length || save.isPending} onClick={() => save.mutate({ settings: { lost_reasons: reasons } })}>
          Save lost reasons
        </Button>
      </SettingsPanel>
      <SettingsPanel id="lr-add" title="Add a reason" description="Keep them short and distinct, like “No budget” or “Went with a competitor”.">
        <form onSubmit={add} aria-label="Add a lost reason" className="flex items-end gap-2">
          <Field label="Reason" className="flex-1">
            {(c) => <TextInput {...c} value={draft} maxLength={80} onChange={(e) => setDraft(e.target.value)} />}
          </Field>
          <Button type="submit" variant="secondary" disabled={!draft.trim()}>
            Add
          </Button>
        </form>
      </SettingsPanel>
    </div>
  );
}

export function LostReasons() {
  const { data } = useWorkspace();
  if (!data) return <Skeleton lines={6} />;
  return <Editor initial={data.settings.lost_reasons ?? []} />;
}
