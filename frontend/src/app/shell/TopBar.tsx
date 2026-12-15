// Mobile top bar (<768, spec §7.0): flame + workspace, search, bell, account.
import { Search } from "lucide-react";
import { Link } from "react-router-dom";
import { useSignedInMe } from "../../lib/useMe";
import { cn } from "../../ui/cn";
import { FlameMark } from "../../ui/FlameMark";
import { IconButton } from "../../ui/IconButton";
import { NotificationBell } from "./NotificationBell";
import { UserMenu } from "./UserMenu";
import { useShellActions } from "./useShellActions";

export function TopBar({ className }: { className?: string }) {
  const me = useSignedInMe();
  const { search } = useShellActions();
  return (
    <header data-top-bar className={cn("sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-surface px-4", className)}>
      <Link to="/today" className="flex min-w-0 flex-1 items-center gap-2" aria-label={`Kindling, ${me.workspace.name}`}>
        <FlameMark className="size-7" />
        <span className="min-w-0">
          <span className="font-display block text-md leading-tight text-ink">Kindling</span>{" "}
          <span className="block truncate text-xs text-ink-3">{me.workspace.name}</span>
        </span>
      </Link>
      <IconButton label="Search leads" icon={<Search aria-hidden className="size-5" strokeWidth={1.75} />} onClick={search} />
      <NotificationBell side="bottom" />
      <UserMenu compact />
    </header>
  );
}
