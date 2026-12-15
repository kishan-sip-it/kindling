// Demo banner (spec §6.3): shown only in a sandbox workspace. "View as Riya
// (member)" / "View as you (admin)" switch the signed-in demo user; "Start
// over" replaces the sandbox with a fresh one.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { AuthResult, TeamUser } from "../../lib/types";
import { useMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";

/** "23 h" / "40 min" until the sandbox expires. */
export function timeLeft(expiresAt: string | null, now: Date = new Date()): string {
  if (!expiresAt) return "24\u00a0h";
  const ms = new Date(expiresAt).getTime() - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return "a moment";
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 1) return `${hours}\u00a0h`; // no-break space: "23 h" never splits
  return `${Math.max(1, Math.floor(ms / 60_000))}\u00a0min`;
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function SandboxBanner() {
  const { data: me } = useMe();
  const isDemo = Boolean(me?.workspace.is_demo);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const now = useNow(60_000);

  const { data: users } = useQuery({
    queryKey: qk.users(),
    queryFn: () => api.get<TeamUser[]>("/api/users"),
    enabled: isDemo,
    staleTime: 5 * 60_000,
  });

  const isAdmin = me?.role === "admin";
  const target = isAdmin
    ? (users?.find((u) => u.is_active && u.role === "member" && u.full_name.startsWith("Riya")) ??
      users?.find((u) => u.is_active && u.role === "member"))
    : users?.find((u) => u.is_active && u.role === "admin");

  // A different person or a new sandbox: drop every cached screen, keep the new session.
  const adopt = async (result: AuthResult) => {
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
    queryClient.setQueryData(qk.me(), result.user);
    await queryClient.invalidateQueries({ queryKey: qk.me() });
  };

  const switchUser = useMutation({
    mutationFn: (userId: string) => api.post<AuthResult>("/api/demo/switch-user", { user_id: userId }),
    onSuccess: async (result) => {
      await adopt(result);
      toast(`You're viewing as ${result.user.full_name}.`);
    },
    onError: () => toast.error("Couldn't switch. Check your connection and try again."),
  });

  const reset = useMutation({
    mutationFn: () => api.post<AuthResult>("/api/demo/reset"),
    onSuccess: async (result) => {
      await adopt(result);
      navigate("/today");
      toast("Fresh demo ready.");
    },
    onError: () => toast.error("Couldn't start over. Check your connection and try again."),
  });

  if (!me || !isDemo) return null;

  // The shared demo-login workspace never expires: no reset or switching there
  // (the server refuses both), and it is not private to one visitor.
  if (!me.workspace.expires_at) {
    return (
      <div role="region" aria-label="Demo" className="border-b border-line bg-ember-soft px-4 py-2 md:px-6 2xl:px-8">
        <p className="text-sm text-ink">Shared demo workspace. Everyone with the demo login sees and changes the same data.</p>
      </div>
    );
  }

  return (
    <div role="region" aria-label="Demo" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-ember-soft px-4 py-2 md:px-6 2xl:px-8">
      <p className="min-w-[16rem] flex-1 text-sm text-ink">
        Demo workspace. Only you can see it, and it resets in {timeLeft(me.workspace.expires_at, now)}.
      </p>
      <div className="flex flex-wrap gap-2">
        {target && (
          <Button size="sm" variant="secondary" loading={switchUser.isPending} onClick={() => switchUser.mutate(target.id)}>
            {isAdmin ? `View as ${target.full_name.split(" ")[0]} (member)` : "View as you (admin)"}
          </Button>
        )}
        <Button size="sm" variant="ghost" loading={reset.isPending} onClick={() => reset.mutate()}>
          Start over
        </Button>
      </div>
    </div>
  );
}
