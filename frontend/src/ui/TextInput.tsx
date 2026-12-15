import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "./cn";

export const controlClass =
  "w-full rounded-ctl border border-line bg-surface px-3 text-ink placeholder:text-ink-3 transition-colors " +
  "hover:border-ink-3 focus:border-ember focus-visible:outline-2 aria-[invalid=true]:border-danger disabled:bg-sunken disabled:text-ink-3";

export const TextInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function TextInput(
  { className, type = "text", ...rest },
  ref,
) {
  return <input ref={ref} type={type} className={cn(controlClass, "min-h-[44px] md:min-h-9", className)} {...rest} />;
});
