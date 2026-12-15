// Mobile bottom tab bar (<768, spec §7.0): Today, Leads, Board, Tasks, More,
// plus the floating "+" above it (safe-area aware).
import { Ellipsis, Plus, Upload, LogOut, UserRound } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import { useSignedInMe } from "../../lib/useMe";
import { cn } from "../../ui/cn";
import { Sheet } from "../../ui/Sheet";
import { useFabHidden } from "./fab";
import { NAV, TAB_PATHS, badgeLabel, useNavBadges } from "./nav";
import { NewMenu } from "./NewMenu";
import { useShellActions } from "./useShellActions";

const tabClass = (active: boolean) =>
  cn(
    "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 text-xs",
    active ? "font-semibold text-ember" : "text-ink-2",
  );

export function TabBar({ className }: { className?: string }) {
  const me = useSignedInMe();
  const badges = useNavBadges();
  const location = useLocation();
  const { signOut } = useShellActions();
  const [moreOpen, setMoreOpen] = useState(false);
  const fabHidden = useFabHidden();
  const tabs = NAV.filter((i) => TAB_PATHS.includes(i.to));
  const more = NAV.filter((i) => !TAB_PATHS.includes(i.to) && (!i.adminOnly || me.role === "admin"));
  const moreActive = more.some((i) => location.pathname.startsWith(i.to));

  return (
    <>
      <nav aria-label="Main" className={cn("fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface pb-safe", className)}>
        <ul className="flex">
          {tabs.map((item) => {
            const count = item.badge ? badges[item.badge] : 0;
            const Icon = item.icon;
            return (
              <li key={item.to} className="flex flex-1">
                <NavLink to={item.to} aria-label={badgeLabel(item, count)} className={({ isActive }) => tabClass(isActive)}>
                  <Icon aria-hidden className="size-5" strokeWidth={1.75} />
                  <span aria-hidden>{item.label}</span>
                  {count > 0 && (
                    <span aria-hidden className="num absolute left-1/2 top-1.5 ml-2 min-w-4 rounded-full bg-ember px-1 text-center text-[11px] font-semibold leading-4 text-ember-ink">
                      {count > 99 ? "99+" : count}
                    </span>
                  )}
                </NavLink>
              </li>
            );
          })}
          <li className="flex flex-1">
            <button type="button" className={tabClass(moreActive)} onClick={() => setMoreOpen(true)} aria-haspopup="dialog">
              <Ellipsis aria-hidden className="size-5" strokeWidth={1.75} />
              <span>More</span>
            </button>
          </li>
        </ul>
      </nav>

      <div className={cn("fixed right-4 z-30 bottom-[calc(72px+var(--safe-bottom))]", fabHidden && "hidden", className)}>
        <NewMenu
          side="top"
          trigger={
            <button
              type="button"
              aria-label="New"
              className="pop flex size-14 items-center justify-center rounded-full bg-ember text-ember-ink"
            >
              <Plus aria-hidden className="size-6" strokeWidth={2} />
            </button>
          }
        />
      </div>

      <Sheet open={moreOpen} onOpenChange={setMoreOpen} title="More" side="bottom">
        <ul className="-mx-2 flex flex-col">
          {more.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link to={item.to} onClick={() => setMoreOpen(false)} className="flex min-h-12 items-center gap-3 rounded-ctl px-2 text-md hover:bg-sunken">
                  <Icon aria-hidden className="size-5 text-ink-3" strokeWidth={1.75} />
                  {item.label}
                </Link>
              </li>
            );
          })}
          {me.role === "admin" && (
            <li>
              <Link to="/leads/import" onClick={() => setMoreOpen(false)} className="flex min-h-12 items-center gap-3 rounded-ctl px-2 text-md hover:bg-sunken">
                <Upload aria-hidden className="size-5 text-ink-3" strokeWidth={1.75} />
                Import CSV
              </Link>
            </li>
          )}
          <li>
            <Link to="/settings/account" onClick={() => setMoreOpen(false)} className="flex min-h-12 items-center gap-3 rounded-ctl px-2 text-md hover:bg-sunken">
              <UserRound aria-hidden className="size-5 text-ink-3" strokeWidth={1.75} />
              My account
            </Link>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                setMoreOpen(false);
                void signOut();
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-ctl px-2 text-md hover:bg-sunken"
            >
              <LogOut aria-hidden className="size-5 text-ink-3" strokeWidth={1.75} />
              Sign out
            </button>
          </li>
        </ul>
      </Sheet>
    </>
  );
}
