// One inline-editable field on lead detail (spec §7.7): looks like text until
// focused, saves on blur or Enter, shows a "Saved" tick, and on an error puts
// the saved value back and shows the server's message. Esc undoes typing.
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { isApiError } from "../../lib/api";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import type { SelectOption } from "../../ui/Select";

const NETWORK_MESSAGE = "Couldn't save. Check your connection and try again.";
const SAVED_MS = 2000;

type Status = "idle" | "saving" | "saved";

export interface InlineFieldProps {
  label: string;
  /** The saved value, as the control shows it ("" for empty). */
  value: string;
  onSave: (next: string) => Promise<unknown>;
  type?: "text" | "email" | "tel" | "date" | "select" | "textarea";
  options?: SelectOption[];
  inputMode?: "text" | "decimal" | "email" | "tel";
  /** A client-side check before saving; returns the error to show. */
  validate?: (next: string) => string | null;
  editable?: boolean;
  /** Shown instead of the control when the field cannot be edited. */
  display?: ReactNode;
  autoComplete?: string;
  className?: string;
}

const control =
  "w-full rounded-ctl border border-transparent bg-transparent px-2 py-1.5 text-base text-ink md:text-sm " +
  "hover:border-line focus:border-line focus:bg-surface aria-[invalid=true]:border-danger";

export function InlineField({
  label,
  value,
  onSave,
  type = "text",
  options,
  inputMode,
  validate,
  editable = true,
  display,
  autoComplete = "off",
  className,
}: InlineFieldProps) {
  const [draft, setDraft] = useState(value);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const focused = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  // Follow the saved value (refetch, another tab) unless the user is typing.
  useEffect(() => {
    if (!focused.current) setDraft(value);
  }, [value]);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function save(next: string) {
    if (next.trim() === value.trim()) {
      setDraft(value);
      return;
    }
    const problem = validate?.(next) ?? null;
    if (problem) {
      setError(problem);
      return;
    }
    const before = value;
    setError(null);
    setStatus("saving");
    try {
      await onSave(type === "textarea" ? next : next.trim());
      setStatus("saved");
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus("idle"), SAVED_MS);
    } catch (err) {
      setDraft(before);
      setStatus("idle");
      setError(isApiError(err) && err.status < 500 ? err.message : NETWORK_MESSAGE);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      setDraft(value);
      setError(null);
      (event.currentTarget as HTMLElement).blur();
      return;
    }
    const submit = event.key === "Enter" && (type !== "textarea" || event.metaKey || event.ctrlKey);
    if (submit) {
      event.preventDefault();
      void save(draft);
    }
  }

  const tick = (
    <span aria-live="polite" className="absolute right-0 top-0 inline-flex items-center gap-1 text-xs text-ink-3">
      {status === "saving" && "Saving…"}
      {status === "saved" && (
        <>
          <Check aria-hidden className="size-3.5 text-ember" strokeWidth={2} />
          Saved
        </>
      )}
    </span>
  );

  return (
    <div className={cn("relative", className)}>
    <Field label={label} error={error} className="gap-0.5">
      {(c) => {
        if (!editable) {
          return (
            <span id={c.id} className="px-2 py-1.5 text-base text-ink md:text-sm">
              {display ?? (value || "—")}
            </span>
          );
        }
        const common = {
          ...c,
          value: draft,
          onFocus: () => {
            focused.current = true;
          },
          onBlur: () => {
            focused.current = false;
            void save(draft);
          },
          onKeyDown,
          className: control,
        };
        if (type === "select") {
          return (
            <select
              {...common}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
                void save(e.target.value);
              }}
              className={cn(control, "min-h-9")}
            >
              {(options ?? []).map((o) => (
                <option key={o.value} value={o.value} disabled={o.disabled}>
                  {o.label}
                </option>
              ))}
            </select>
          );
        }
        if (type === "textarea") {
          return (
            <textarea
              {...common}
              rows={3}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
              }}
              className={cn(control, "resize-y")}
            />
          );
        }
        return (
          <input
            {...common}
            type={type}
            inputMode={inputMode}
            autoComplete={autoComplete}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
          />
        );
      }}
    </Field>
    {tick}
    </div>
  );
}
