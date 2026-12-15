// "Log what happened?" (spec §7.4): kind + outcome chips and an optional
// note, shown inline after a follow-up is done (or for "Log call").
import { useId, useState, type FormEvent } from "react";
import type { ActivityKind, ActivityOutcome } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { Textarea } from "../../ui/Textarea";
import { ACTIVITY_KIND_OPTIONS } from "../leads/PreviewPane";
import { useLogActivity } from "../leads/leadMutations";

export const OUTCOME_OPTIONS: Array<{ value: ActivityOutcome; label: string }> = [
  { value: "connected", label: "Connected" },
  { value: "no_answer", label: "No answer" },
  { value: "left_voicemail", label: "Left voicemail" },
  { value: "replied", label: "Replied" },
  { value: "meeting_booked", label: "Meeting booked" },
];

export function Chips<T extends string>({
  label,
  options,
  value,
  onChange,
  allowNone = false,
}: {
  label: string;
  /** Clicking the picked chip again clears it. */
  allowNone?: boolean;
  options: Array<{ value: T; label: string }>;
  value: T | null;
  onChange: (v: T | null) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(on && allowNone ? null : o.value)}
            className={cn(
              "min-h-[44px] rounded-full border px-3 text-sm md:min-h-8",
              on ? "border-ember bg-ember-soft font-semibold text-ink" : "border-line bg-surface text-ink-2 hover:bg-sunken",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function LogWhatHappened({
  leadId,
  leadName,
  initialKind = "call",
  title = "Log what happened?",
  onDone,
}: {
  leadId: string;
  leadName: string;
  initialKind?: ActivityKind;
  title?: string;
  /** Called after logging or skipping. */
  onDone: () => void;
}) {
  const id = useId();
  const log = useLogActivity();
  const [kind, setKind] = useState<ActivityKind | null>(initialKind);
  const [outcome, setOutcome] = useState<ActivityOutcome | null>(null);
  const [content, setContent] = useState("");
  const isNote = kind === "note";
  const valid = !!kind && (content.trim().length > 0 || (!isNote && outcome !== null));

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !kind) return;
    log.mutate({
      leadId,
      body: { kind, outcome: isNote ? null : outcome, content: content.trim() },
      message: `Logged on ${leadName}`,
    });
    onDone();
  }

  return (
    <form
      role="group"
      aria-labelledby={`${id}-title`}
      onSubmit={submit}
      className="flex flex-col gap-3 border-b border-line bg-sunken px-4 py-3 last:border-b-0 max-md:px-3"
    >
      <p id={`${id}-title`} className="text-sm font-semibold text-ink">
        {title}
      </p>
      <Chips label="Kind" options={ACTIVITY_KIND_OPTIONS} value={kind} onChange={setKind} />
      {!isNote && <Chips label="Outcome" options={OUTCOME_OPTIONS} value={outcome} onChange={setOutcome} allowNone />}
      <Field label="Note" optional>
        {(c) => <Textarea {...c} rows={2} value={content} onChange={(e) => setContent(e.target.value)} maxLength={10000} />}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={!valid}>
          Log it
        </Button>
        <Button size="sm" variant="ghost" onClick={onDone}>
          Skip
        </Button>
      </div>
    </form>
  );
}
