// "Turn off {name}'s account?" (spec §7.10). When they own open leads or
// tasks, an admin must pick who takes them over.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { api, isApiError } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { Paged, Task, TeamUser } from "../../lib/types";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";
import { Select } from "../../ui/Select";

const plural = (n: number, word: string) => `${n} open ${word}${n === 1 ? "" : "s"}`;

export function DeactivateDialog({ user, team, onClose }: { user: TeamUser; team: TeamUser[]; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const tasks = useQuery({
    queryKey: qk.tasks({ owner: user.id }),
    queryFn: () => api.get<Paged<Task>>("/api/tasks", { owner: user.id }),
  });
  const openLeads = user.open_leads ?? 0;
  // Open tasks sort first; when the page holds no done task, every task counted
  // in `total` is open (the page may be capped at 100 rows).
  const items = tasks.data?.items ?? [];
  const openInPage = items.filter((t) => !t.done_at).length;
  const openTasks = openInPage === items.length ? Math.max(tasks.data?.total ?? 0, openInPage) : openInPage;
  const needsChoice = openLeads > 0 || openTasks > 0;

  const turnOff = useMutation({
    mutationFn: () => api.post(`/api/users/${user.id}/deactivate`, needsChoice ? { reassign_to: target } : {}),
    onSuccess: () => {
      for (const key of [qk.users(), qk.leads(), qk.tasks(), qk.today(), qk.pipeline(), ["audit"]]) void queryClient.invalidateQueries({ queryKey: key });
      toast(`${user.full_name}'s account is off.`);
      onClose();
    },
    onError: (e) => setError(isApiError(e) ? e.message : "Couldn't save. Check your connection and try again."),
  });

  function confirm() {
    if (tasks.isPending || tasks.isError) return;
    if (needsChoice && !target) return setError("Choose who takes over their work.");
    turnOff.mutate();
  }

  const others = team.filter((u) => u.id !== user.id && u.is_active);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title="Turn off account"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" onClick={confirm} disabled={turnOff.isPending || tasks.isPending || tasks.isError}>
            Turn off account
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <p className="text-base text-ink">Turn off {user.full_name}'s account? They are signed out now and can't sign in.</p>
        {tasks.isPending ? (
          <p className="text-sm text-ink-3">Counting their open work…</p>
        ) : tasks.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="text-sm font-semibold text-danger">Couldn't count their open tasks. Check your connection and try again.</p>
            <Button variant="secondary" onClick={() => void tasks.refetch()} disabled={tasks.isFetching}>
              Retry
            </Button>
          </div>
        ) : needsChoice ? (
          <Field label={`Reassign their ${plural(openLeads, "lead")} and ${plural(openTasks, "task")} to:`} error={error}>
            {(c) => (
              <Select
                {...c}
                value={target}
                onChange={(e) => {
                  setTarget(e.target.value);
                  setError(null);
                }}
                options={[{ value: "", label: "Choose a teammate" }, ...others.map((u) => ({ value: u.id, label: u.full_name }))]}
              />
            )}
          </Field>
        ) : (
          <>
            <p className="text-sm text-ink-2">They have no open leads or tasks to hand over.</p>
            {error && <p className="text-sm font-semibold text-danger">{error}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}
