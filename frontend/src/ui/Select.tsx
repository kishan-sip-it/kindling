import { ChevronDown } from "lucide-react";
import { forwardRef, type SelectHTMLAttributes } from "react";
import { cn } from "./cn";
import { controlClass } from "./TextInput";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

/** A native select (best on phones), styled like the other controls. */
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { options?: SelectOption[] }>(
  function Select({ className, options, children, ...rest }, ref) {
    return (
      <div className={cn("relative", className)}>
        <select ref={ref} className={cn(controlClass, "min-h-[44px] md:min-h-9 appearance-none pr-9")} {...rest}>
          {options?.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
          {children}
        </select>
        <ChevronDown aria-hidden strokeWidth={1.75} className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" />
      </div>
    );
  },
);
