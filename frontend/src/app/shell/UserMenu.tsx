import { ChevronsUpDown, Keyboard, LogOut, UserRound } from "lucide-react";
import { useSignedInMe } from "../../lib/useMe";
import { Avatar } from "../../ui/Avatar";
import { cn } from "../../ui/cn";
import { Menu } from "../../ui/Menu";
import { useShellActions } from "./useShellActions";

/** Account menu: My account, keyboard shortcuts, sign out. `compact` shows only the avatar. */
export function UserMenu({ compact = false, className }: { compact?: boolean; className?: string }) {
  const me = useSignedInMe();
  const { navigate, openShortcuts, signOut } = useShellActions();
  const icon = (I: typeof LogOut) => <I aria-hidden className="size-4" strokeWidth={1.75} />;
  return (
    <Menu
      label="Account"
      side={compact ? "right" : "top"}
      align="end"
      items={[
        { heading: <span className="block truncate">{me.email}</span> },
        { label: "My account", icon: icon(UserRound), onSelect: () => navigate("/settings/account") },
        { label: "Keyboard shortcuts", icon: icon(Keyboard), shortcut: "?", onSelect: openShortcuts },
        "separator",
        { label: "Sign out", icon: icon(LogOut), onSelect: () => void signOut() },
      ]}
      trigger={
        <button
          type="button"
          aria-label={compact ? `Account: ${me.full_name}` : `Account: ${me.full_name}, ${me.role === "admin" ? "Admin" : "Member"}`}
          className={cn(
            "flex min-h-[44px] items-center gap-2 rounded-ctl text-left hover:bg-sunken",
            compact ? "size-11 justify-center" : "w-full px-2",
            className,
          )}
        >
          <Avatar name={me.full_name} />
          {!compact && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-ink">{me.full_name}</span>{" "}
                <span className="block truncate text-xs text-ink-3">{me.role === "admin" ? "Admin" : "Member"}</span>
              </span>
              <ChevronsUpDown aria-hidden className="size-4 text-ink-3" strokeWidth={1.75} />
            </>
          )}
        </button>
      }
    />
  );
}
