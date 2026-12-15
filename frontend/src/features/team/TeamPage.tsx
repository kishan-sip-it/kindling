// Team `/team` (spec §7.10), admins only. ≥1280: table + 400 px right pane
// (Add member, then the one-time password, then audit events). 768–1279:
// table, audit below, "Add member" in a sheet. 390: cards, editor in a
// full-screen sheet. Members get "Admins only" and no admin form in the DOM.
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AdminsOnly } from "../../app/pages/AdminsOnly";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { TeamUser } from "../../lib/types";
import { DESKTOP_QUERY, useMediaQuery } from "../../lib/useMediaQuery";
import { useSignedInMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { EmptyState } from "../../ui/EmptyState";
import { Sheet } from "../../ui/Sheet";
import { Skeleton } from "../../ui/Skeleton";
import { useTeam } from "../leads/NewLeadDialog";
import { PANE_QUERY } from "../tasks/TasksPage";
import { AuditList } from "./AuditList";
import { DeactivateDialog } from "./DeactivateDialog";
import { MemberEditor, type IssuedPassword } from "./MemberEditor";
import { OneTimePassword } from "./OneTimePassword";
import { TeamCards, TeamTable, type RowActions } from "./TeamTable";

function TeamAdmin() {
  const me = useSignedInMe();
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const wide = useMediaQuery(PANE_QUERY);
  const queryClient = useQueryClient();
  const { data: team, isPending, isError, refetch } = useTeam();
  const [issued, setIssued] = useState<IssuedPassword | null>(null);
  const [adding, setAdding] = useState(false);
  const [deactivating, setDeactivating] = useState<TeamUser | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: qk.users() });
    void queryClient.invalidateQueries({ queryKey: ["audit"] });
  };
  const failed = (error: unknown) => toast(isApiError(error) ? error.message : "Couldn't save. Check your connection and try again.");

  const reset = useMutation({
    mutationFn: (user: TeamUser) => api.post<{ one_time_password: string }>(`/api/users/${user.id}/reset-password`),
    onSuccess: (data, user) => {
      setIssued({ name: user.full_name, password: data.one_time_password });
      refresh();
    },
    onError: failed,
  });
  const reactivate = useMutation({
    mutationFn: (user: TeamUser) => api.post(`/api/users/${user.id}/reactivate`),
    onSuccess: (_d, user) => {
      toast(`${user.full_name} can sign in again.`);
      refresh();
    },
    onError: failed,
  });
  const actions: RowActions = { onReset: (u) => reset.mutate(u), onDeactivate: setDeactivating, onReactivate: (u) => reactivate.mutate(u) };

  const onIssued = (value: IssuedPassword) => {
    setIssued(value);
    setAdding(false);
  };
  const users = [...(team ?? [])].sort((a, b) => Number(b.is_active) - Number(a.is_active) || a.full_name.localeCompare(b.full_name));

  const list = isPending ? (
    <Skeleton lines={5} />
  ) : isError ? (
    <EmptyState title="Couldn't load the team." body="Check your connection and try again." action={<Button onClick={() => void refetch()}>Try again</Button>} />
  ) : desktop ? (
    <TeamTable users={users} meId={me.id} actions={actions} />
  ) : (
    <TeamCards users={users} meId={me.id} actions={actions} />
  );

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="font-display text-xl text-ink">Team</h1>
        <p className="text-sm text-ink-3">
          <span className="num">{users.filter((u) => u.is_active).length}</span> active
        </p>
        {!wide && (
          <Button variant="primary" size="sm" className="ml-auto" onClick={() => setAdding(true)}>
            Add member
          </Button>
        )}
      </header>
      {wide ? (
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_400px] items-start gap-6">
          {list}
          <aside data-third-column aria-label="Add member and recent changes" className="flex flex-col gap-6">
            <section aria-labelledby="add-title" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
              <h2 id="add-title" className="text-base font-semibold text-ink">
                Add member
              </h2>
              <MemberEditor onIssued={onIssued} />
            </section>
            {issued && <OneTimePassword name={issued.name} password={issued.password} onDismiss={() => setIssued(null)} />}
            <AuditList />
          </aside>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {list}
          <AuditList />
        </div>
      )}
      {!wide && (
        <>
          <Sheet open={adding} onOpenChange={setAdding} title="Add member" side={desktop ? "right" : "bottom"} className={desktop ? undefined : "h-dvh max-h-dvh rounded-none"}>
            <MemberEditor onIssued={onIssued} />
          </Sheet>
          <Dialog open={!!issued} onOpenChange={(o) => !o && setIssued(null)} title="One-time password">
            {issued && <OneTimePassword name={issued.name} password={issued.password} />}
          </Dialog>
        </>
      )}
      {deactivating && <DeactivateDialog user={deactivating} team={users} onClose={() => setDeactivating(null)} />}
    </div>
  );
}

export function TeamPage() {
  const me = useSignedInMe();
  if (me.role !== "admin") return <AdminsOnly />;
  return <TeamAdmin />;
}
