// Timeline composer (spec §7.7): kind tabs, outcome chips, "What happened?",
// ⌘/Ctrl-Enter saves, "When" defaults to now, optional "Set next step".
import { useState, type FormEvent } from "react";
import type { ActivityKind, ActivityOutcome, Lead } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { Textarea } from "../../ui/Textarea";
import { TextInput } from "../../ui/TextInput";
import { useLogActivity } from "../leads/leadMutations";
import { Chips, OUTCOME_OPTIONS } from "../today/LogWhatHappened";

const KINDS: Array<{ value: ActivityKind; label: string }> = [
  { value: "note", label: "Note" },
  { value: "call", label: "Call" },
  { value: "email", label: "Email" },
  { value: "meeting", label: "Meeting" },
  { value: "whatsapp", label: "WhatsApp" },
];

/** "YYYY-MM-DDTHH:mm" in the browser's zone, for datetime-local. */
function localNow(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function Composer({ lead, onDone, className }: { lead: Pick<Lead, "id" | "name">; onDone?: () => void; className?: string }) {
  const log = useLogActivity();
  const [kind, setKind] = useState<ActivityKind>("note");
  const [outcome, setOutcome] = useState<ActivityOutcome | null>(null);
  const [content, setContent] = useState("");
  const [when, setWhen] = useState("");
  const [nextOn, setNextOn] = useState(false);
  const [nextTitle, setNextTitle] = useState("");
  const [nextDate, setNextDate] = useState("");
  const isNote = kind === "note";
  const valid = content.trim().length > 0 || (!isNote && outcome !== null);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!valid) return;
    log.mutate({
      leadId: lead.id,
      body: {
        kind,
        outcome: isNote ? null : outcome,
        content: content.trim(),
        ...(when ? { occurred_at: new Date(when).toISOString() } : {}),
        ...(nextOn && nextTitle.trim()
          ? { next_task: { title: nextTitle.trim(), kind: "todo", due_at: nextDate || null, due_has_time: false } }
          : {}),
      },
      message: `Logged on ${lead.name}`,
    });
    setContent("");
    setOutcome(null);
    setWhen("");
    setNextOn(false);
    setNextTitle("");
    setNextDate("");
    onDone?.();
  }

  return (
    <form onSubmit={submit} aria-label="Log activity" className={cn("flex flex-col gap-3 rounded-card border border-line bg-surface p-3", className)}>
      <div role="tablist" aria-label="Activity kind" className="scrollbar-none flex gap-1 overflow-x-auto">
        {KINDS.map((k) => (
          <button
            key={k.value}
            type="button"
            role="tab"
            aria-selected={kind === k.value}
            onClick={() => setKind(k.value)}
            className={cn(
              "min-h-[44px] shrink-0 rounded-ctl px-3 text-sm md:min-h-8",
              kind === k.value ? "bg-sunken font-semibold text-ink" : "text-ink-2 hover:bg-sunken",
            )}
          >
            {k.label}
          </button>
        ))}
      </div>
      {!isNote && <Chips label="Outcome" options={OUTCOME_OPTIONS} value={outcome} onChange={setOutcome} allowNone />}
      <Field label="What happened?">
        {(c) => (
          <Textarea
            {...c}
            rows={3}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit(e);
            }}
          />
        )}
      </Field>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="When" hint="Leave empty for now" className="min-w-[200px] flex-1">
          {(c) => <TextInput {...c} type="datetime-local" value={when} max={localNow()} onChange={(e) => setWhen(e.target.value)} />}
        </Field>
        <label className="inline-flex min-h-[44px] items-center gap-2 text-sm text-ink-2 md:min-h-9">
          <input type="checkbox" checked={nextOn} onChange={(e) => setNextOn(e.target.checked)} className="size-4 accent-[var(--ember)]" />
          Set next step
        </label>
        <Button type="submit" variant="primary" size="sm" className="ml-auto" disabled={!valid} loading={log.isPending}>
          Save
        </Button>
      </div>
      {nextOn && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Next step" className="min-w-[200px] flex-[2]">
            {(c) => <TextInput {...c} value={nextTitle} onChange={(e) => setNextTitle(e.target.value)} placeholder={`Call ${lead.name}`} />}
          </Field>
          <Field label="Due" optional className="min-w-[160px] flex-1">
            {(c) => <TextInput {...c} type="date" value={nextDate} onChange={(e) => setNextDate(e.target.value)} />}
          </Field>
        </div>
      )}
    </form>
  );
}
