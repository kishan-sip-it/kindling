// My account `/settings/account` (spec §7.10): name and timezone, password,
// sign out everywhere, calendar feed (shown once, Copy and Rotate),
// notifications, theme and the single-key shortcuts toggle (WCAG 2.1.4).
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { useShellActions } from "../../app/shell/useShellActions";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { AuthResult, Me, UserPrefs } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TextInput } from "../../ui/TextInput";
import { MIN_PASSWORD_LENGTH } from "../auth/ChangePassword";
import { CopyButton } from "../team/OneTimePassword";
import { SettingsPanel, Switch } from "./SettingsLayout";

const FALLBACK = "Couldn't save. Check your connection and try again.";

function timezones(current: string): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  const zones = intl.supportedValuesOf?.("timeZone") ?? ["Asia/Kolkata", "UTC", "Europe/London", "America/New_York", "Asia/Singapore", "Asia/Dubai"];
  return zones.includes(current) ? zones : [current, ...zones];
}

function useSaveMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: { full_name?: string; timezone?: string; prefs?: Partial<UserPrefs> }) => api.patch<Me>("/api/me", body),
    onSuccess: (me) => queryClient.setQueryData(qk.me(), me),
    onError: (error) => toast(isApiError(error) ? error.message : FALLBACK),
  });
}

function Profile({ me }: { me: Me }) {
  const save = useSaveMe();
  const [name, setName] = useState(me.full_name);
  const [tz, setTz] = useState(me.timezone);
  function submit(event: FormEvent) {
    event.preventDefault();
    save.mutate({ full_name: name.trim(), timezone: tz }, { onSuccess: () => toast("Profile saved") });
  }
  return (
    <SettingsPanel id="profile-title" title="Profile">
      <form onSubmit={submit} aria-label="Profile" className="flex flex-col gap-3">
        <Field label="Name">{(c) => <TextInput {...c} value={name} autoComplete="name" onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Email" hint="Ask an admin to change your email.">
          {(c) => <TextInput {...c} value={me.email} readOnly />}
        </Field>
        <Field label="Time zone" hint="Due dates and reminders use this time zone.">
          {(c) => <Select {...c} value={tz} onChange={(e) => setTz(e.target.value)} options={timezones(me.timezone).map((z) => ({ value: z, label: z.replace(/_/g, " ") }))} />}
        </Field>
        <Button type="submit" variant="primary" className="self-start" disabled={save.isPending || !name.trim()}>
          Save profile
        </Button>
      </form>
    </SettingsPanel>
  );
}

function Password() {
  const queryClient = useQueryClient();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [errors, setErrors] = useState<{ current?: string; next?: string; form?: string }>({});
  const change = useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) => api.post<AuthResult>("/api/me/password", body),
    onSuccess: (result) => {
      queryClient.setQueryData(qk.me(), result.user);
      setCurrent("");
      setNext("");
      toast("Password changed. Other sessions are signed out.");
    },
    onError: (error) => {
      if (isApiError(error) && error.field === "current_password") setErrors({ current: error.message });
      else if (isApiError(error) && error.field === "new_password") setErrors({ next: error.message });
      else setErrors({ form: isApiError(error) ? error.message : FALLBACK });
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    const found: typeof errors = {};
    if (!current) found.current = "Enter your current password.";
    if (next.length < MIN_PASSWORD_LENGTH) found.next = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    setErrors(found);
    if (Object.keys(found).length) return;
    change.mutate({ current_password: current, new_password: next });
  }
  return (
    <SettingsPanel id="password-title" title="Password" description="Changing it signs you out on every other device.">
      <form onSubmit={submit} aria-label="Change password" noValidate className="flex flex-col gap-3">
        <Field label="Current password" error={errors.current}>
          {(c) => <TextInput {...c} type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}
        </Field>
        <Field label="New password" error={errors.next} hint={`At least ${MIN_PASSWORD_LENGTH} characters. A short phrase works well.`}>
          {(c) => <TextInput {...c} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
        </Field>
        {errors.form && <p className="text-sm font-semibold text-danger">{errors.form}</p>}
        <Button type="submit" variant="primary" className="self-start" disabled={change.isPending}>
          Change password
        </Button>
      </form>
    </SettingsPanel>
  );
}

function Sessions() {
  const { signOut } = useShellActions();
  const all = useMutation({
    mutationFn: () => api.post("/api/auth/logout-all"),
    onSuccess: () => void signOut(),
    onError: (error) => toast(isApiError(error) ? error.message : FALLBACK),
  });
  return (
    <SettingsPanel id="sessions-title" title="Sessions" description="Lost a phone or used a shared computer? Sign out on every device, this one too.">
      <Button variant="secondary" className="self-start" onClick={() => all.mutate()} disabled={all.isPending}>
        Sign out everywhere
      </Button>
    </SettingsPanel>
  );
}

function CalendarFeed() {
  const [url, setUrl] = useState<string | null>(null);
  const rotate = useMutation({
    mutationFn: () => api.post<{ url: string }>("/api/me/calendar-token"),
    onSuccess: (data) => setUrl(data.url),
    onError: (error) => toast(isApiError(error) ? error.message : FALLBACK),
  });
  return (
    <SettingsPanel
      id="calendar-title"
      title="Calendar feed"
      description="Subscribe in Google Calendar, Outlook or Apple Calendar to see your open tasks. Anyone with the link can see them, so keep it private."
    >
      {url ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-ink-2">Copy it now. It won't be shown again; Rotate makes a new link and stops the old one.</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded-ctl bg-sunken px-3 py-2 font-mono text-sm text-ink">{url}</code>
            <CopyButton text={url} />
            <Button size="sm" variant="ghost" onClick={() => rotate.mutate()} disabled={rotate.isPending}>
              Rotate
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm text-ink-3">A new link stops any link you made before.</p>
          <Button variant="secondary" onClick={() => rotate.mutate()} disabled={rotate.isPending}>
            Create feed link
          </Button>
        </div>
      )}
    </SettingsPanel>
  );
}

function Preferences({ me }: { me: Me }) {
  const save = useSaveMe();
  const prefs = me.prefs ?? {};
  const theme = prefs.theme ?? "light";
  return (
    <SettingsPanel id="prefs-title" title="Preferences" third>
      <Switch
        label="Notifications"
        hint="Show the bell badge for new leads, assignments and overdue tasks."
        checked={prefs.notifications !== false}
        onChange={(value) => save.mutate({ prefs: { notifications: value } })}
      />
      <Switch
        label="Desktop alerts"
        hint="Also show new notifications as browser alerts while Kindling is open in a tab."
        checked={prefs.browser_alerts === true}
        onChange={async (value) => {
          if (value) {
            if (typeof Notification === "undefined") {
              toast.error("This browser can't show alerts.");
              return;
            }
            const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
            if (permission !== "granted") {
              toast.error("Alerts are blocked. Allow notifications for this site in your browser settings.");
              return;
            }
          }
          save.mutate({ prefs: { browser_alerts: value } });
        }}
      />
      <Switch
        label="Keyboard shortcuts"
        hint="Single keys like c, t and g t. Turn off if you use a screen reader or voice control."
        checked={prefs.shortcuts !== false}
        onChange={(value) => save.mutate({ prefs: { shortcuts: value } })}
      />
      <Field label="Theme">
        {(c) => (
          <Select
            {...c}
            value={theme}
            onChange={(e) => {
              const value = e.target.value as NonNullable<UserPrefs["theme"]>;
              document.documentElement.dataset.theme = value;
              save.mutate({ prefs: { theme: value } });
            }}
            options={[
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
              { value: "system", label: "Match my device" },
            ]}
          />
        )}
      </Field>
    </SettingsPanel>
  );
}

export function MyAccount() {
  const me = useSignedInMe();
  return (
    <div className="grid min-w-0 gap-4 xl:grid-cols-2 2xl:grid-cols-3">
      <Profile me={me} />
      <Password />
      <Preferences me={me} />
      <CalendarFeed />
      <Sessions />
    </div>
  );
}
