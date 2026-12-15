// Left rail (spec §7.0): 64 px icons at 768–1279, 232 px with labels at ≥1280,
// 248 px at ≥1600. Flame + "Kindling", workspace, "+ New", sections with
// badges, then bell and user menu at the bottom. Active: ember text + 2 px bar.
import { Plus } from "lucide-react";
import { NavLink } from "react-router-dom";
import { useSignedInMe } from "../../lib/useMe";
import { cn } from "../../ui/cn";
import { FlameMark } from "../../ui/FlameMark";
import { NotificationBell } from "./NotificationBell";
import { NAV, badgeLabel, useNavBadges } from "./nav";
import { NewMenu } from "./NewMenu";
import { UserMenu } from "./UserMenu";

// At 768–1279 the label is a tooltip-like flyout on hover/focus; from 1280 it is inline.
const flyout =
  "pointer-events-none absolute left-full z-50 ml-2 hidden whitespace-nowrap rounded-ctl bg-ink px-2 py-1 text-xs text-bg " +
  "group-hover:block group-focus-visible:block xl:pointer-events-auto xl:static xl:ml-0 xl:block xl:bg-transparent xl:p-0 xl:text-base xl:text-inherit";

export function Rail({ className }: { className?: string }) {
  const me = useSignedInMe();
  const badges = useNavBadges();
  const items = NAV.filter((i) => !i.adminOnly || me.role === "admin");

  return (
    <aside
      data-rail
      className={cn(
        "sticky top-0 h-dvh shrink-0 flex-col border-r border-line bg-surface",
        "w-rail-icon xl:w-rail 2xl:w-rail-wide",
        className,
      )}
    >
      <div className="flex flex-col items-center gap-1 px-2 pb-2 pt-4 xl:items-stretch xl:px-3">
        <div className="flex items-center gap-2 xl:px-2">
          <FlameMark />
          <span className="font-display hidden text-lg text-ink xl:inline">Kindling</span>
        </div>
        <p className="hidden truncate px-2 pt-1 text-sm text-ink-3 xl:block" title={me.workspace.name}>
          {me.workspace.name}
        </p>
        <span className="sr-only xl:hidden">{me.workspace.name}</span>
        <div className="mt-3 w-full">
          <NewMenu
            side="right"
            trigger={
              <button
                type="button"
                aria-label="New"
                className="group relative flex h-10 w-full items-center justify-center gap-2 rounded-ctl bg-ember font-semibold text-ember-ink hover:brightness-95 xl:justify-start xl:px-3"
              >
                <Plus aria-hidden className="size-4" strokeWidth={2} />
                <span className={flyout}>New</span>
              </button>
            }
          />
        </div>
      </div>

      <nav aria-label="Main" className="min-h-0 flex-1 px-2 py-2 xl:overflow-y-auto xl:px-3">
        <ul className="flex flex-col gap-0.5">
          {items.map((item) => {
            const count = item.badge ? badges[item.badge] : 0;
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  aria-label={badgeLabel(item, count)}
                  className={({ isActive }) =>
                    cn(
                      "group relative flex h-10 items-center justify-center gap-3 rounded-ctl hover:bg-sunken xl:justify-start xl:px-3",
                      !isActive && "text-ink-2 hover:text-ink",
                      isActive && "font-semibold text-ember before:absolute before:-left-2 before:inset-y-1.5 before:w-0.5 before:rounded-full before:bg-ember xl:before:-left-3",
                    )
                  }
                >
                  <Icon aria-hidden className="size-5 shrink-0" strokeWidth={1.75} />
                  <span className={flyout}>{item.label}</span>{" "}
                  {count > 0 && (
                    <span
                      aria-hidden
                      className="num absolute right-1 top-1 min-w-4 rounded-full bg-ember px-1 text-center text-[11px] font-semibold leading-4 text-ember-ink xl:static xl:ml-auto xl:min-w-5 xl:px-1.5 xl:text-xs xl:leading-5"
                    >
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="flex flex-col items-center gap-1 border-t border-line px-2 py-3 xl:items-stretch xl:px-3">
        <div className="flex xl:px-1">
          <NotificationBell side="right" />
        </div>
        <div className="hidden xl:block">
          <UserMenu />
        </div>
        <div className="xl:hidden">
          <UserMenu compact />
        </div>
      </div>
    </aside>
  );
}
