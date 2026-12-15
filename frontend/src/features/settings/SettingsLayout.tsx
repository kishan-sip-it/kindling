// Settings `/settings/*` (spec §7.10): a left sub-nav at ≥1024 and a
// sideways list of sections above the page on smaller screens. Admin-only
// sections are hidden from members (the routes also render "Admins only").
import { useId, type ReactNode } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { useSignedInMe } from "../../lib/useMe";
import { cn } from "../../ui/cn";

const SECTIONS = [
  { to: "/settings/account", label: "My account", admin: false },
  { to: "/settings/workspace", label: "Workspace", admin: true },
  { to: "/settings/form", label: "Capture form", admin: true },
  { to: "/settings/tags", label: "Tags", admin: false },
  { to: "/settings/lost-reasons", label: "Lost reasons", admin: true },
];

export function SettingsLayout() {
  const me = useSignedInMe();
  const sections = SECTIONS.filter((s) => !s.admin || me.role === "admin");
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-4">
      <h1 className="font-display text-xl text-ink">Settings</h1>
      <div className="flex min-w-0 flex-1 flex-col gap-4 lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:items-start lg:gap-6">
        <nav aria-label="Settings" className="scrollbar-none -mx-4 overflow-x-auto px-4 md:mx-0 md:px-0 lg:sticky lg:top-6">
          <ul className="flex gap-1 border-b border-line lg:flex-col lg:border-b-0">
            {sections.map((s) => (
              <li key={s.to} className="shrink-0">
                <NavLink
                  to={s.to}
                  className={({ isActive }) =>
                    cn(
                      "flex min-h-[44px] items-center whitespace-nowrap px-3 text-base md:min-h-9 lg:rounded-ctl lg:border-l-2 lg:border-transparent",
                      isActive ? "border-b-2 border-ember font-semibold text-ember lg:border-b-0 lg:border-l-ember lg:bg-surface" : "text-ink-2 hover:text-ink",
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
export function SettingsPanel({ title, id, description, children, className }: { title: string; id: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-4 md:p-6", className)}>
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
