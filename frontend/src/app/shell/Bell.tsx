// The notification bell (spec §2.2 S6): unread count, polled every 60 s while
// the tab is visible; the list opens in a popover.
import * as Popover from "@radix-ui/react-popover";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell as BellIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import type { NotificationList } from "../../lib/types";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";

export function Bell({ side = "right", className }: { side?: "right" | "bottom"; className?: string }) {
  const queryClient = useQueryClient();
  const { data } = useQuery({
    queryKey: qk.notifications(),
    queryFn: () => api.get<NotificationList>("/api/notifications"),
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  });
  const markAll = useMutation({
    mutationFn: () => api.post("/api/notifications/read", { all: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.notifications() }),
  });
  const unread = data?.unread_count ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          title="Notifications"
          className={cn(
            "relative inline-flex size-11 md:size-9 shrink-0 items-center justify-center rounded-ctl text-ink-2 hover:bg-sunken hover:text-ink",
            className,
          )}
        >
          <BellIcon aria-hidden className="size-5" strokeWidth={1.75} />
          {unread > 0 && (
            <span aria-hidden className="num absolute right-1 top-1 min-w-4 rounded-full bg-ember px-1 text-[11px] font-semibold leading-4 text-ember-ink">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          align="end"
          sideOffset={8}
          className="pop z-50 flex max-h-[70vh] w-[min(360px,calc(100vw-32px))] flex-col rounded-card border border-line bg-surface"
        >
          <div className="flex items-center justify-between border-b border-line px-3 py-2">
            <p className="text-base font-semibold">Notifications</p>
            {unread > 0 && (
              <Button size="sm" variant="ghost" loading={markAll.isPending} onClick={() => markAll.mutate()}>
                Mark all read
              </Button>
            )}
          </div>
          <ul className="min-h-0 flex-1 overflow-y-auto">
            {(data?.items ?? []).length === 0 && <li className="px-3 py-4 text-sm text-ink-2">Nothing new. You're all caught up.</li>}
            {(data?.items ?? []).map((n) => (
              <li key={n.id} className="border-b border-line last:border-0">
                <Popover.Close asChild>
                  <Link
                    to={n.lead_id ? `/leads/${n.lead_id}` : "/tasks"}
                    className="flex gap-2 px-3 py-2.5 hover:bg-sunken"
                  >
                    <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-ember")} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block text-sm", !n.read_at && "font-semibold")}>{n.body}</span>
                      <span className="text-xs text-ink-3">{formatRelative(n.created_at)}</span>
                    </span>
                  </Link>
                </Popover.Close>
              </li>
            ))}
          </ul>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
