// Forced password change `/change-password` (spec §7.3, §6.2.5): a user with
// a one-time password picks their own before anything else opens.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useShellActions } from "../../app/shell/useShellActions";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { AuthResult } from "../../lib/types";
import { useMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";
import { Field } from "../../ui/Field";
import { TextInput } from "../../ui/TextInput";
import { AuthLayout } from "./AuthLayout";
import { commonErrorCopy } from "./copy";
import { forgetOneTimePassword, takeOneTimePassword } from "./pendingPassword";

// Mirrors backend security/passwords.py (MIN_LENGTH 10, MAX_BYTES 72).
export const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_BYTES = 72;

type Strength = { level: 0 | 1 | 2 | 3; text: string };

/** A hint only; the server has the final word (too short, too long, too common). */
export function passwordStrength(password: string): Strength {
  if (!password) return { level: 0, text: `Use at least ${MIN_PASSWORD_LENGTH} characters. A short phrase works well.` };
  if (password.length < MIN_PASSWORD_LENGTH) {
    const left = MIN_PASSWORD_LENGTH - password.length;
    return { level: 1, text: `Too short: ${left} more character${left === 1 ? "" : "s"}.` };
  }
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (password.length >= 16 || (password.length >= 12 && kinds >= 3)) return { level: 3, text: "Strong." };
  return { level: 2, text: "Okay. A few more characters make it stronger." };
}

type Errors = { current?: string; next?: string; confirm?: string };

function StrengthMeter({ strength }: { strength: Strength }) {
  return (
    <div className="flex items-center gap-2" aria-hidden>
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className={cn(
            "h-1 flex-1 rounded-full",
            n <= strength.level ? (strength.level === 1 ? "bg-danger" : "bg-ember") : "bg-line",
          )}
        />
      ))}
    </div>
  );
}

export function ChangePassword() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { signOut } = useShellActions();
  // Read once: the password typed on /login a moment ago, if any.
  const [remembered] = useState(takeOneTimePassword);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) => api.post<AuthResult>("/api/me/password", body),
    onSuccess: (result) => {
      forgetOneTimePassword();
      queryClient.setQueryData(qk.me(), result.user);
      toast("Password saved. Welcome to Kindling.");
      navigate("/today", { replace: true });
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 422) {
        if (error.field === "current_password") return setErrors({ current: error.message });
        if (error.field === "new_password") return setErrors({ next: error.message });
      }
      setFormError(commonErrorCopy(error));
    },
  });

  if (me && !me.must_change_password && !save.isPending && !save.isSuccess) return <Navigate to="/today" replace />;

  const strength = passwordStrength(next);
  const askCurrent = !remembered;

  const validate = (field: keyof Errors): string | undefined => {
    if (field === "current") return askCurrent && !current ? "Enter the one-time password from your admin." : undefined;
    if (field === "next") {
      if (next.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
      if (new TextEncoder().encode(next).length > MAX_PASSWORD_BYTES) return `Use at most ${MAX_PASSWORD_BYTES} characters.`;
      return undefined;
    }
    if (!confirm) return "Type the new password again.";
    return confirm === next ? undefined : "The two passwords don't match.";
  };

  const blur = (field: keyof Errors) => () => {
    // Blur-first: only fields that have been typed in get an error before submit.
    const value = field === "current" ? current : field === "next" ? next : confirm;
    if (value) setErrors((prev) => ({ ...prev, [field]: validate(field) }));
  };
  const clear = (field: keyof Errors) => {
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    setFormError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const found: Errors = { current: validate("current"), next: validate("next"), confirm: validate("confirm") };
    setErrors(found);
    setFormError(null);
    if (found.current || found.next || found.confirm) return;
    save.mutate({ current_password: askCurrent ? current : (remembered ?? ""), new_password: next });
  };

  return (
    <AuthLayout>
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-xl text-ink">Choose your own password</h1>
        <p className="max-w-[70ch] text-base text-ink-2">
          Your admin gave you a one-time password. Pick one only you know to open Kindling.
        </p>
      </div>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        {/* Password managers pair the new password with this account. */}
        <input type="email" name="username" autoComplete="username" value={me?.email ?? ""} readOnly hidden />
        {askCurrent && (
          <Field label="One-time password" error={errors.current}>
            {(control) => (
              <TextInput
                {...control}
                type="password"
                autoComplete="current-password"
                value={current}
                onBlur={blur("current")}
                onChange={(e) => {
                  setCurrent(e.target.value);
                  clear("current");
                }}
              />
            )}
          </Field>
        )}
        <Field label="New password" error={errors.next} hint={strength.text}>
          {(control) => (
            <TextInput
              {...control}
              type="password"
              autoComplete="new-password"
              value={next}
              onBlur={blur("next")}
              onChange={(e) => {
                setNext(e.target.value);
                clear("next");
              }}
            />
          )}
        </Field>
        <StrengthMeter strength={strength} />
        <Field label="Confirm new password" error={errors.confirm}>
          {(control) => (
            <TextInput
              {...control}
              type="password"
              autoComplete="new-password"
              value={confirm}
              onBlur={blur("confirm")}
              onChange={(e) => {
                setConfirm(e.target.value);
                clear("confirm");
              }}
            />
          )}
        </Field>
        <Button type="submit" variant="primary" loading={save.isPending} className="w-full">
          {save.isPending ? "Saving…" : "Save password"}
        </Button>
        {formError && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {formError}
          </p>
        )}
      </form>
      <Button variant="ghost" className="self-start" onClick={() => void signOut()}>
        Sign out
      </Button>
    </AuthLayout>
  );
}
