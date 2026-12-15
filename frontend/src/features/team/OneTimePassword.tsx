// A one-time password shown once after "Add member" or "Reset password"
// (spec §7.10), with Copy.
import { useState } from "react";
import { Button } from "../../ui/Button";

export function oneTimePasswordCopy(name: string): string {
  return `Share this one-time password privately. ${name} must choose a new one at first sign-in. It won't be shown again.`;
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="secondary"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        );
      }}
    >
      {label}
      <span className="sr-only" aria-live="polite">
        {copied ? " (copied)" : ""}
      </span>
    </Button>
  );
}

export function OneTimePassword({ name, password, onDismiss }: { name: string; password: string; onDismiss?: () => void }) {
  return (
    <section aria-labelledby="otp-title" className="flex flex-col gap-3 rounded-card border border-ember bg-surface p-4">
      <h2 id="otp-title" className="text-base font-semibold text-ink">
        One-time password for {name}
      </h2>
      <p className="text-sm text-ink-2">{oneTimePasswordCopy(name)}</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="num min-w-0 flex-1 break-all rounded-ctl bg-sunken px-3 py-2 font-mono text-base text-ink">{password}</code>
        <CopyButton text={password} />
      </div>
      {onDismiss && (
        <Button type="button" size="sm" variant="ghost" className="self-start" onClick={onDismiss}>
          Done
        </Button>
      )}
    </section>
  );
}
