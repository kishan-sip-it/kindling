// Asks why a lead (or a selection) is lost before the move is sent (spec §7.6).
// Reasons come from workspace.settings.lost_reasons; free text is allowed.
import { useEffect, useState } from "react";
import { useMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { TextInput } from "../../ui/TextInput";

const FALLBACK_REASONS = ["Price", "Went with a competitor", "No budget", "No response", "Not a fit"];
const MAX_REASON = 120;

export function LostReasonDialog({
  open,
  onOpenChange,
  onConfirm,
  count = 1,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (reason: string) => void;
  /** How many leads are being marked lost (title copy). */
  count?: number;
}) {
  const { data: me } = useMe();
  const reasons = me?.workspace.settings.lost_reasons?.length ? me.workspace.settings.lost_reasons : FALLBACK_REASONS;
  const [picked, setPicked] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPicked(null);
      setOther("");
      setError(null);
    }
  }, [open]);

  const reason = (picked ?? other).trim();

  function confirm() {
    if (!reason) {
      setError("Pick a reason or write one.");
      return;
    }
    onConfirm(reason.slice(0, MAX_REASON));
    onOpenChange(false);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={count > 1 ? `Why were these ${count} leads lost?` : "Why was this lead lost?"}
      description="The reason shows up in Reports."
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Keep it open
          </Button>
          <Button variant="primary" onClick={confirm}>
            Mark as lost
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div role="radiogroup" aria-label="Reason" className="flex flex-wrap gap-2">
          {reasons.map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={picked === r}
              onClick={() => {
                setPicked(picked === r ? null : r);
                setError(null);
              }}
              className={cn(
                "min-h-[44px] rounded-full border px-3 text-sm md:min-h-8",
                picked === r ? "border-ember bg-ember-soft font-semibold text-ink" : "border-line bg-surface text-ink-2 hover:bg-sunken",
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <Field label="Other reason" optional error={error}>
          {(control) => (
            <TextInput
              {...control}
              value={other}
              maxLength={MAX_REASON}
              onChange={(e) => {
                setOther(e.target.value);
                setPicked(null);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirm();
              }}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
