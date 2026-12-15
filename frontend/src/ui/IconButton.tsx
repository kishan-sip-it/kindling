import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cn } from "./cn";

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "aria-label" | "children"> {
  /** Required: the accessible name (aria-label) and the hover title. */
  label: string;
  icon: ReactNode;
  variant?: "ghost" | "secondary";
}

/** An icon-only button. Always ≥44 px on mobile, 36 px from 768 up. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = "ghost", className, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        "relative inline-flex size-11 md:size-9 shrink-0 items-center justify-center rounded-ctl text-ink-2 transition-colors",
        "hover:bg-sunken hover:text-ink disabled:opacity-55",
        variant === "secondary" && "border border-line bg-surface",
        className,
      )}
      {...rest}
    >
      {icon}
    </button>
  );
});
