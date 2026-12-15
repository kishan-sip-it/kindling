// The team list (spec §7.10): a table at ≥768 (name, email, role inline
// select, status, open leads, overdue tasks, last login, row menu) and cards
// on phones. Role changes that would leave no admin come back as 409
// last_admin; the select snaps back and a toast explains why.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { api, isApiError } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import type { Role, TeamUser } from "../../lib/types";
import { Avatar } from "../../ui/Avatar";
import { cn } from "../../ui/cn";
import { IconButton } from "../../ui/IconButton";
import { Menu, type MenuEntry } from "../../ui/Menu";
import { Select } from "../../ui/Select";

export const LAST_ADMIN_MESSAGE = "Kindling needs at least one admin.";

export interface RowActions {
  onReset: (user: TeamUser) => void;
  onDeactivate: (user: TeamUser) => void;
  onReactivate: (user: TeamUser) => void;
}

function useRoleChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ user, role }: { user: TeamUser; role: Role }) => api.patch<TeamUser>(`/api/users/${user.id}`, { role }),
    onSuccess: (_data, { user, role }) => {
      void queryClient.invalidateQueries({ queryKey: qk.users() });
      void queryClient.invalidateQueries({ queryKey: ["audit"] });
      toast(`${user.full_name} is now ${role === "admin" ? "an admin" : "a member"}.`);
    },
    onError: (error) => {
      toast(isApiError(error) && error.code === "last_admin" ? LAST_ADMIN_MESSAGE : isApiError(error) ? error.message : "Couldn't save. Check your connection and try again.");
    },
  });
}

function RoleSelect({ user }: { user: TeamUser }) {
  const change = useRoleChange();
  return (
    <Select
      aria-label={`Role of ${user.full_name}`}
      value={user.role}
      disabled={!user.is_active || change.isPending}
      onChange={(e) => change.mutate({ user, role: e.target.value as Role })}
      options={[
        { value: "admin", label: "Admin" },
        { value: "member", label: "Member" },
      ]}
      className="w-32"
    />
  );
}

function RowMenu({ user, actions }: { user: TeamUser; actions: RowActions }) {
  const items: MenuEntry[] = [{ label: "Reset password", onSelect: () => actions.onReset(user), disabled: !user.is_active }];
  if (user.is_active) items.push({ label: "Deactivate", danger: true, onSelect: () => actions.onDeactivate(user) });
  else items.push({ label: "Reactivate", onSelect: () => actions.onReactivate(user) });
  return (
    <Menu
      align="end"
      label={`Actions for ${user.full_name}`}
      items={items}
      trigger={<IconButton label={`Actions for ${user.full_name}`} icon={<MoreHorizontal className="size-4" strokeWidth={1.75} />} />}
    />
  );
}

function Status({ user }: { user: TeamUser }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-sm", user.is_active ? "text-ink-2" : "text-ink-3")}>
      <span aria-hidden className={cn("size-2 rounded-full", user.is_active ? "bg-ember" : "border border-dashed border-ink-3")} />
      {user.is_active ? "Active" : "Turned off"}
    </span>
  );
}

const lastLogin = (u: TeamUser) => (u.last_login_at ? formatRelative(u.last_login_at) : "Never");

export function TeamTable({ users, meId, actions }: { users: TeamUser[]; meId: string; actions: RowActions }) {
  // relative: the sr-only header text is absolutely positioned; without a
  // containing block here it escapes the scroller and widens the page.
  return (
    <div className="relative min-w-0 overflow-x-auto rounded-card border border-line bg-surface">
      <table aria-label="Team" className="w-full border-collapse text-left">
        <thead>
          <tr className="border-b border-line text-xs text-ink-3">
            <th scope="col" className="px-3 py-2 font-semibold">Name</th>
            <th scope="col" className="px-3 py-2 font-semibold">Email</th>
            <th scope="col" className="px-3 py-2 font-semibold">Role</th>
            <th scope="col" className="px-3 py-2 font-semibold">Status</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Open leads</th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">Overdue tasks</th>
            <th scope="col" className="px-3 py-2 font-semibold">Last login</th>
            <th scope="col" className="w-12 px-3 py-2"><span className="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id} className={cn("h-11 border-b border-line last:border-b-0", !u.is_active && "text-ink-3")}>
              <td className="px-3 py-1.5">
                <span className="flex items-center gap-2">
                  <Avatar name={u.full_name} size="sm" />
                  <span className="truncate text-base text-ink">{u.full_name}</span>
                  {u.id === meId && <span className="text-xs text-ink-3">(you)</span>}
                </span>
              </td>
              <td className="max-w-[28ch] truncate px-3 py-1.5 text-sm text-ink-2">{u.email}</td>
              <td className="px-3 py-1.5"><RoleSelect user={u} /></td>
              <td className="px-3 py-1.5"><Status user={u} /></td>
              <td className="num px-3 py-1.5 text-right">{u.open_leads ?? 0}</td>
              <td className={cn("num px-3 py-1.5 text-right", (u.overdue_tasks ?? 0) > 0 && "font-semibold text-danger")}>{u.overdue_tasks ?? 0}</td>
              <td className="num px-3 py-1.5 text-sm text-ink-2">{lastLogin(u)}</td>
              <td className="px-3 py-1.5">{u.id !== meId && <RowMenu user={u} actions={actions} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TeamCards({ users, meId, actions }: { users: TeamUser[]; meId: string; actions: RowActions }) {
  return (
    <ul aria-label="Team" className="flex flex-col gap-2">
      {users.map((u) => (
        <li key={u.id} className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3">
          <div className="flex items-center gap-2">
            <Avatar name={u.full_name} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold text-ink">
                {u.full_name} {u.id === meId && <span className="text-xs font-normal text-ink-3">(you)</span>}
              </p>
              <p className="truncate text-sm text-ink-2">{u.email}</p>
            </div>
            {u.id !== meId && <RowMenu user={u} actions={actions} />}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
            <RoleSelect user={u} />
            <Status user={u} />
            <span><span className="num">{u.open_leads ?? 0}</span> open leads</span>
            <span className={cn((u.overdue_tasks ?? 0) > 0 && "font-semibold text-danger")}><span className="num">{u.overdue_tasks ?? 0}</span> overdue</span>
            <span>Last login {lastLogin(u)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}
