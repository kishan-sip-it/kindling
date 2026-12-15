import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "./cn";
import { controlClass } from "./TextInput";

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea(
  { className, rows = 4, ...rest },
  ref,
) {
  return <textarea ref={ref} rows={rows} className={cn(controlClass, "py-2 leading-normal", className)} {...rest} />;
});
