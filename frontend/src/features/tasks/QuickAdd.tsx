// Quick add (spec §7.8): "Call Priya tomorrow 10am" becomes a task with the
// parsed due time; text that is not a date stays in the title.
import { useState, type FormEvent } from "react";
import { parseQuickDue } from "../../lib/dates";
import { formatDue } from "../../lib/format";
import { Button } from "../../ui/Button";
import { TextInput } from "../../ui/TextInput";
import { useCreateTask } from "./taskMutations";

export function QuickAdd({ tz, assigneeId }: { tz: string; assigneeId?: string | null }) {
  const create = useCreateTask();
  const [text, setText] = useState("");
  const parsed = text.trim() ? parseQuickDue(text, new Date(), tz) : null;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!parsed || !parsed.title) return;
    create.mutate({
      title: parsed.title,
      kind: /^(call|ring|phone)\b/i.test(parsed.title) ? "call" : /^(email|mail|send)\b/i.test(parsed.title) ? "email" : /^(meet|demo)\b/i.test(parsed.title) ? "meeting" : "todo",
      due_at: parsed.due_at,
      due_has_time: parsed.due_has_time,
      ...(assigneeId ? { assignee_id: assigneeId } : {}),
    });
    setText("");
  }

  return (
    <form onSubmit={submit} aria-label="Add a task" className="flex flex-col gap-1.5">
      <label htmlFor="quick-add" className="text-sm font-semibold text-ink">
        Quick add
      </label>
      <div className="flex gap-2">
        <TextInput
          id="quick-add"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Call Priya tomorrow 10am"
          aria-describedby="quick-add-hint"
          className="flex-1"
          autoComplete="off"
        />
        <Button type="submit" variant="primary" disabled={!parsed?.title}>
          Add task
        </Button>
      </div>
      <p id="quick-add-hint" className="text-xs text-ink-3" aria-live="polite">
        {parsed?.due_at
          ? `"${parsed.title}", due ${formatDue({ due_at: parsed.due_at, due_has_time: parsed.due_has_time }, tz).text}`
          : "Add a day or time: today, tomorrow, friday, next week, in 3 days, 10am, 14:30."}
      </p>
    </form>
  );
}
