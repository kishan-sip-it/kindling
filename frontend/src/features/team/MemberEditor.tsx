// "Add member" (spec §7.10): name, email, role. The server answers with a
// one-time password that the page shows once.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Role, TeamUser } from "../../lib/types";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";
import { TextInput } from "../../ui/TextInput";

export interface IssuedPassword {
  name: string;
  password: string;
}

export function MemberEditor({ onIssued }: { onIssued: (issued: IssuedPassword) => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [errors, setErrors] = useState<{ full_name?: string; email?: string; form?: string }>({});

  const add = useMutation({
    mutationFn: (body: { full_name: string; email: string; role: Role }) =>
      api.post<{ user: TeamUser; one_time_password: string }>("/api/users", body),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: qk.users() });
      void queryClient.invalidateQueries({ queryKey: ["audit"] });
      onIssued({ name: result.user.full_name, password: result.one_time_password });
      setName("");
      setEmail("");
      setRole("member");
    },
    onError: (error) => {
      if (isApiError(error) && (error.field === "email" || error.field === "full_name")) setErrors({ [error.field]: error.message });
      else setErrors({ form: isApiError(error) ? error.message : "Couldn't save. Check your connection and try again." });
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.full_name = "Enter their name.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = "Enter an email like name@company.com.";
    setErrors(next);
    if (Object.keys(next).length) return;
    add.mutate({ full_name: name.trim(), email: email.trim(), role });
  }

  return (
    <form onSubmit={submit} aria-label="Add member" noValidate className="flex flex-col gap-3">
      <Field label="Name" error={errors.full_name}>
        {(c) => <TextInput {...c} value={name} autoComplete="off" onChange={(e) => setName(e.target.value)} />}
      </Field>
      <Field label="Email" error={errors.email}>
        {(c) => <TextInput {...c} type="email" value={email} autoComplete="off" onChange={(e) => setEmail(e.target.value)} />}
      </Field>
      <Field label="Role">
        {(c) => (
          <Select
            {...c}
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            options={[
              { value: "member", label: "Member" },
              { value: "admin", label: "Admin" },
            ]}
          />
        )}
      </Field>
      {errors.form && <p className="text-sm font-semibold text-danger">{errors.form}</p>}
      <Button type="submit" variant="primary" className="self-start" disabled={add.isPending}>
        Add member
      </Button>
    </form>
  );
}
