// Sign in `/login` (spec §7.3). A signed-in visitor goes straight on to
// `next` (same-site paths only) or /today.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { safeNext } from "../../app/guards";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { AuthResult } from "../../lib/types";
import { useMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { IconButton } from "../../ui/IconButton";
import { TextInput } from "../../ui/TextInput";
import { AuthLayout } from "./AuthLayout";
import { COPY, commonErrorCopy, waitCopy } from "./copy";
import { DemoButton } from "./DemoButton";
import { forgetOneTimePassword, rememberOneTimePassword } from "./pendingPassword";

export function loginErrorCopy(error: unknown): string {
  if (isApiError(error)) {
    if (error.code === "invalid_credentials") return COPY.invalidCredentials;
    if (error.code === "account_deactivated") return COPY.deactivated;
    if (error.code === "password_login_disabled") return COPY.passwordLoginDisabled;
    if (error.code === "rate_limited") return waitCopy(error.retryAfter);
  }
  return commonErrorCopy(error);
}

type FieldErrors = { email?: string; password?: string };

export function Login() {
  const { data: me } = useMe();
  const [params] = useSearchParams();
  const next = safeNext(params.get("next"));
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});

  const signIn = useMutation({
    mutationFn: (body: { email: string; password: string }) => api.post<AuthResult>("/api/auth/login", body),
    onSuccess: (result, body) => {
      if (result.user.must_change_password) rememberOneTimePassword(body.password);
      else forgetOneTimePassword();
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      // Setting the session re-renders this page into <Navigate to={next} />.
      queryClient.setQueryData(qk.me(), result.user);
    },
  });

  if (me) return <Navigate to={next} replace />;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = email.trim();
    const found: FieldErrors = {
      email: trimmed ? undefined : "Enter your email.",
      password: password ? undefined : "Enter your password.",
    };
    setErrors(found);
    if (found.email || found.password) return;
    signIn.mutate({ email: trimmed, password });
  };

  return (
    <AuthLayout>
      <div className="flex flex-col gap-2">
        <h1 className="font-display text-xl text-ink">Sign in</h1>
        <p className="text-base text-ink-2">Use the email your admin added you with.</p>
      </div>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label="Sign in">
        <Field label="Email" error={errors.email}>
          {(control) => (
            <TextInput
              {...control}
              type="email"
              name="email"
              autoComplete="username"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
              }}
            />
          )}
        </Field>
        <Field label="Password" error={errors.password}>
          {(control) => (
            <div className="relative">
              <TextInput
                {...control}
                type={showPassword ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                className="pr-12"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
              />
              {/* IconButton is position: relative itself, so a wrapper pins it inside the field. */}
              <span className="absolute inset-y-0 right-0 flex items-center">
                <IconButton
                  label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  icon={showPassword ? <EyeOff aria-hidden className="size-4" strokeWidth={1.75} /> : <Eye aria-hidden className="size-4" strokeWidth={1.75} />}
                  onClick={() => setShowPassword((v) => !v)}
                />
              </span>
            </div>
          )}
        </Field>
        <Button type="submit" variant="primary" loading={signIn.isPending} className="w-full">
          {signIn.isPending ? "Signing in…" : "Sign in"}
        </Button>
        {signIn.isError && (
          <p role="alert" className="text-sm font-semibold text-danger">
            {loginErrorCopy(signIn.error)}
          </p>
        )}
      </form>
      <div className="flex items-center gap-3 text-sm text-ink-3" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
      <DemoButton variant="outline" fullWidth />
    </AuthLayout>
  );
}
