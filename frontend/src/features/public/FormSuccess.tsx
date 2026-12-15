// Replaces the hosted form after a submission (spec §7.2).
import { CheckCircle2 } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "../../ui/Button";

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

export function FormSuccess({ name, onAgain }: { name: string; onAgain: () => void }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // Screen readers and keyboards land on the confirmation, not on a vanished button.
  useEffect(() => headingRef.current?.focus(), []);
  const first = firstName(name);
  return (
    <div role="status" className="flex flex-col items-start gap-4">
      <CheckCircle2 aria-hidden strokeWidth={1.75} className="size-8 text-ember" />
      <h2 ref={headingRef} tabIndex={-1} className="font-display text-xl text-ink outline-none">
        {first ? `Thanks, ${first}. We've got it.` : "Thanks. We've got it."}
      </h2>
      <p className="max-w-[70ch] text-base text-ink-2">A real person will reply within one working day.</p>
      <Button variant="secondary" onClick={onAgain}>
        Send another
      </Button>
    </div>
  );
}
