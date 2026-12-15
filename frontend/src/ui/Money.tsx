import { formatMoney } from "../lib/format";
import type { Money as MoneyValue } from "../lib/types";
import { cn } from "./cn";

/** A money amount with tabular figures: ₹2,40,000. */
export function Money({ amount, currency, className }: { amount: MoneyValue | undefined; currency: string; className?: string }) {
  return <span className={cn("num whitespace-nowrap", className)}>{formatMoney(amount, currency)}</span>;
}
