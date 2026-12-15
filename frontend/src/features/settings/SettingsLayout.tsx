// Settings `/settings/*` (spec §7.10): a left sub-nav at ≥1024. Below 1024
// it is list-then-page: `/settings` is a full-width list of sections and each
// section page has a "Back to Settings" link instead. Admin-only sections are
// hidden from members (the routes also render "Admins only").
import { useId, type ReactNode } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { useMediaQuery } from "../../lib/useMediaQuery";
import { useSignedInMe } from "../../lib/useMe";
import { cn } from "../../ui/cn";

const SECTIONS = [
  { to: "/settings/account", label: "My account", admin: false },
  { to: "/settings/workspace", label: "Workspace", admin: true },
  { to: "/settings/form", label: "Capture form", admin: true },
  { to: "/settings/tags", label: "Tags", admin: false },
  { to: "/settings/lost-reasons", label: "Lost reasons", admin: true },
];

export const SETTINGS_WIDE_QUERY = "(min-width: 1024px)";

export function SettingsLayout() {
  const me = useSignedInMe();
  const wide = useMediaQuery(SETTINGS_WIDE_QUERY);
  const { pathname } = useLocation();
  const sections = SECTIONS.filter((s) => !s.admin || me.role === "admin");
  const isIndex = pathname.replace(/\/+$/, "") === "/settings";

  if (!wide) {
    if (isIndex)
      return (
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <h1 className="font-display text-xl text-ink">Settings</h1>
          <nav aria-label="Settings">
            <ul className="flex flex-col divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
              {sections.map((s) => (
                <li key={s.to}>
                  <Link to={s.to} className="flex min-h-[48px] items-center justify-between gap-4 px-4 text-base text-ink hover:bg-sunken">
                    {s.label}
                    <span aria-hidden className="text-ink-3">
                      ›
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      );
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <Link to="/settings" className="flex min-h-[44px] items-center gap-1 self-start text-base text-ink-2 hover:text-ink">
          <span aria-hidden>‹</span> Back to Settings
        </Link>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    );
  }

  if (isIndex) return <Navigate to="/settings/account" replace />;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <h1 className="font-display text-xl text-ink">Settings</h1>
      <div className="grid min-w-0 flex-1 grid-cols-[200px_minmax(0,1fr)] items-start gap-6">
        <nav aria-label="Settings" className="sticky top-6">
          <ul className="flex flex-col gap-1">
            {sections.map((s) => (
              <li key={s.to}>
                <NavLink
                  to={s.to}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-9 items-center whitespace-nowrap rounded-ctl border-l-2 px-3 text-base",
                      isActive ? "border-l-ember bg-surface font-semibold text-ember" : "border-transparent text-ink-2 hover:text-ink",
                    )
                  }
                >
                  {s.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

/** A titled card that fills its grid cell. */
export function SettingsPanel({
  title,
  id,
  description,
  children,
  className,
  third,
}: {
  title: string;
  id: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Marks the panel in the third grid column at >=1600 (E2E layout check). */
  third?: boolean;
}) {
  return (
    <section data-third-column={third || undefined} aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6", className)}>
      <div className="flex flex-col gap-1">
        <h2 id={id} className="text-md font-semibold text-ink">
          {title}
        </h2>
        {description && <p className="max-w-[70ch] text-sm text-ink-2">{description}</p>}
      </div>
      {children}
    </section>
  );
}

/** An on/off switch with a visible label. */
export function Switch({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-4">
      <div className="flex flex-col">
        <span className="text-base text-ink" id={id}>
          {label}
        </span>
        {hint && <span className="text-sm text-ink-3">{hint}</span>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-50",
          checked ? "border-ember bg-ember" : "border-line bg-sunken",
        )}
      >
        <span aria-hidden className={cn("absolute top-0.5 size-[18px] rounded-full bg-surface shadow transition-transform", checked ? "left-0.5 translate-x-5" : "left-0.5")} />
      </button>
    </div>
  );
}
