// "New lead" (spec §7.5): name and email required, the rest optional. A
// possible duplicate shows after the email (or phone) field loses focus.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { TeamUser } from "../../lib/types";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TextInput } from "../../ui/TextInput";
import { DuplicateHint } from "./DuplicateHint";
import { useCreateLead, type DuplicateLead } from "./leadMutations";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_VALUE = 9_999_999_999.99;

export const SOURCE_OPTIONS = [
  { value: "manual", label: "Added by hand" },
  { value: "website", label: "Website" },
  { value: "referral", label: "Referral" },
  { value: "event", label: "Event" },
  { value: "import", label: "Import" },
  { value: "other", label: "Other" },
];

export function sourceLabel(source: string | null | undefined): string {
  return SOURCE_OPTIONS.find((o) => o.value === source)?.label ?? (source || "—");
}

export function fetchUsers() {
  return api.get<TeamUser[]>("/api/users");
}

/** Active team members, for owner pickers. */
export function useTeam(opts: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: qk.users(), queryFn: fetchUsers, staleTime: 5 * 60_000, enabled: opts.enabled ?? true });
}

type Values = { name: string; email: string; phone: string; company: string; value: string; source: string; owner: string };
type FieldName = keyof Values;

export function parseAmount(raw: string): number | null | "invalid" {
  const cleaned = raw.replace(/[,\s₹$]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0 || n > MAX_VALUE) return "invalid";
  return Math.round(n * 100) / 100;
}

function validate(field: FieldName, v: Values): string | undefined {
  if (field === "name" && !v.name.trim()) return "Add a name.";
  if (field === "email") {
    if (!v.email.trim()) return "Add an email address.";
    if (!EMAIL_RE.test(v.email.trim())) return "Use an email like name@company.com.";
  }
  if (field === "value" && parseAmount(v.value) === "invalid") return "Use an amount from 0 to 9,99,99,99,999.99.";
  return undefined;
}

export function NewLeadDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const me = useSignedInMe();
  const navigate = useNavigate();
  const isAdmin = me.role === "admin";
  const team = useTeam();
  const create = useCreateLead();
  const empty: Values = { name: "", email: "", phone: "", company: "", value: "", source: "manual", owner: isAdmin ? me.id : "" };
  const [values, setValues] = useState<Values>(empty);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [dupes, setDupes] = useState<{ reason: "email" | "phone"; items: DuplicateLead[] } | null>(null);
  const asked = useRef<{ email: string; phone: string }>({ email: "", phone: "" });

  useEffect(() => {
    if (!open) return;
    setValues((v) => ({ ...v, name: "", email: "", phone: "", company: "", value: "" }));
    setErrors({});
    setDupes(null);
    asked.current = { email: "", phone: "" };
  }, [open]);

  const set = (field: FieldName) => (e: { target: { value: string } }) => {
    const value = e.target.value;
    setValues((v) => ({ ...v, [field]: value }));
    // Errors clear while typing; they come back on blur (spec forms rule).
    if (errors[field]) setErrors((x) => ({ ...x, [field]: undefined }));
  };

  async function lookUp(kind: "email" | "phone", raw: string) {
    const value = kind === "email" ? raw.trim().toLowerCase() : raw.trim();
    if (!value || asked.current[kind] === value) return;
    if (kind === "email" && !EMAIL_RE.test(value)) return;
    if (kind === "phone" && value.replace(/\D/g, "").length < 6) return;
    asked.current[kind] = value;
    try {
      const items = await api.get<DuplicateLead[]>("/api/leads/duplicates", { [kind]: value });
      if (asked.current[kind] !== value) return;
      if (items.length) setDupes({ reason: kind, items });
      else setDupes((d) => (d?.reason === kind ? null : d));
    } catch {
      // The hint is a nicety; the server checks again on save.
    }
  }

  const blur = (field: FieldName) => () => {
    const error = validate(field, values);
    setErrors((x) => ({ ...x, [field]: error }));
    if (field === "email" || field === "phone") void lookUp(field, values[field]);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found: Partial<Record<FieldName, string>> = {};
    for (const f of ["name", "email", "value"] as FieldName[]) found[f] = validate(f, values);
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const amount = parseAmount(values.value);
    try {
      const { lead } = await create.mutateAsync({
        name: values.name.trim(),
        email: values.email.trim().toLowerCase(),
        phone: values.phone.trim() || null,
        company: values.company.trim() || null,
        value_amount: amount === "invalid" ? null : amount,
        source: values.source,
        ...(isAdmin ? { assignee_id: values.owner || null } : {}),
      });
      onOpenChange(false);
      navigate(`/leads/${lead.id}`);
    } catch (error) {
      if (isApiError(error) && error.field && error.field in empty) {
        setErrors((x) => ({ ...x, [error.field as FieldName]: error.message }));
      }
    }
  }

  const currency = me.workspace.settings.currency ?? "INR";
  const owners = (team.data ?? []).filter((u) => u.is_active);

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="New lead"
      footer={
        <>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="new-lead-form" loading={create.isPending}>
            Add lead
          </Button>
        </>
      }
    >
      <form id="new-lead-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" error={errors.name} className="sm:col-span-2">
          {(c) => <TextInput {...c} value={values.name} onChange={set("name")} onBlur={blur("name")} autoComplete="off" maxLength={255} />}
        </Field>
        <Field label="Email" error={errors.email}>
          {(c) => (
            <TextInput {...c} type="email" inputMode="email" value={values.email} onChange={set("email")} onBlur={blur("email")} autoComplete="off" maxLength={255} />
          )}
        </Field>
        <Field label="Phone" optional>
          {(c) => <TextInput {...c} type="tel" inputMode="tel" value={values.phone} onChange={set("phone")} onBlur={blur("phone")} autoComplete="off" maxLength={50} />}
        </Field>
        {dupes && (
          <div className="sm:col-span-2">
            <DuplicateHint duplicates={dupes.items} reason={dupes.reason} />
          </div>
        )}
        <Field label="Company" optional>
          {(c) => <TextInput {...c} value={values.company} onChange={set("company")} autoComplete="off" maxLength={255} />}
        </Field>
        <Field label={`Deal value (${currency})`} optional error={errors.value}>
          {(c) => <TextInput {...c} inputMode="decimal" value={values.value} onChange={set("value")} onBlur={blur("value")} className="num" />}
        </Field>
        <Field label="Source">
          {(c) => <Select {...c} value={values.source} onChange={set("source")} options={SOURCE_OPTIONS.filter((o) => o.value !== "import")} />}
        </Field>
        {isAdmin && (
          <Field label="Owner">
            {(c) => (
              <Select
                {...c}
                value={values.owner}
                onChange={set("owner")}
                options={[
                  { value: "", label: "Unassigned" },
                  ...owners.map((u) => ({ value: u.id, label: u.id === me.id ? `${u.full_name} (you)` : u.full_name })),
                  ...(owners.some((u) => u.id === me.id) ? [] : [{ value: me.id, label: `${me.full_name} (you)` }]),
                ]}
              />
            )}
          </Field>
        )}
      </form>
    </Dialog>
  );
}
