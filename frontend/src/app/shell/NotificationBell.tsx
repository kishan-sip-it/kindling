// The notification bell (spec §2.2 S6): GET /api/notifications?unread=1 is
// polled every 60 s, only while the tab is visible; the full list loads when
// the popover opens. With "Desktop alerts" on in My account (and the browser's
// permission granted) new unread items also show as browser notifications.
import * as Popover from "@radix-ui/react-popover";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Bell as BellIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../lib/api";
import { formatRelative } from "../../lib/format";
import { qk } from "../../lib/queryKeys";
import type { NotificationList } from "../../lib/types";
import { useMe } from "../../lib/useMe";
import { Button } from "../../ui/Button";
import { cn } from "../../ui/cn";

export const POLL_MS = 60_000;

const isVisible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

/** Shows a browser notification for unread items that arrive after the first poll. */
function useDesktopAlerts(data: NotificationList | undefined, enabled: boolean) {
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const ids = data.items.map((n) => n.id);
    const known = seen.current;
    seen.current = new Set([...(known ?? []), ...ids]);
    if (!known || !enabled || typeof Notification === "undefined" || Notification.permission !== "granted") return;
    for (const n of data.items) {
      if (!known.has(n.id)) new Notification("Kindling", { body: n.body, tag: n.id });
    }
  }, [data, enabled]);
}

export function NotificationBell({ side = "right", className }: { side?: "right" | "bottom"; className?: string }) {
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const { data: unreadData } = useQuery({
    queryKey: [...qk.notifications(), "unread"],
    queryFn: () => api.get<NotificationList>("/api/notifications", { unread: 1 }),
    refetchInterval: () => (isVisible() ? POLL_MS : false),
    refetchIntervalInBackground: false,
    staleTime: 30_000,
  });
  const { data: listData } = useQuery({
    queryKey: [...qk.notifications(), "all"],
    queryFn: () => api.get<NotificationList>("/api/notifications"),
    enabled: open,
  });
  const data = open && listData ? listData : unreadData;
  useDesktopAlerts(unreadData, me?.prefs?.browser_alerts === true);
  const markAll = useMutation({
    mutationFn: () => api.post("/api/notifications/read", { all: true }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk.notifications() }),
  });
  const badgeOn = me?.prefs?.notifications !== false;
  const unread = badgeOn ? (unreadData?.unread_count ?? 0) : 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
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
            {(unreadData?.unread_count ?? 0) > 0 && (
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
