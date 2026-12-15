// Money, relative times and due dates (spec §8, §9.1).
import type { Money, Task } from "./types";

const DASH = "—";
const moneyFormats = new Map<string, Intl.NumberFormat>();

function moneyFormat(currency: string, decimals: number): Intl.NumberFormat {
  const cacheKey = `${currency}:${decimals}`;
  let fmt = moneyFormats.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    moneyFormats.set(cacheKey, fmt);
  }
  return fmt;
}

/** ₹2,40,000 / ₹12,34,567.50 / $240,000: en-IN grouping for INR, en-US otherwise;
 *  no decimals for whole amounts, exactly two otherwise. null → "—". */
export function formatMoney(amount: Money | undefined, currency: string): string {
  if (amount === null || amount === undefined || amount === "") return DASH;
  const value = typeof amount === "number" ? amount : Number(amount);
  if (!Number.isFinite(value)) return DASH;
  const decimals = Math.round(value * 100) % 100 === 0 ? 0 : 2;
  const code = (currency || "INR").toUpperCase();
  try {
    return moneyFormat(code, decimals).format(value);
  } catch {
    // Unknown currency code: plain grouping with the code in front.
    const n = new Intl.NumberFormat("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return `${code} ${n.format(value)}`;
  }
}

/** Compact amount for tight spots (column sums): ₹2.4L, ₹1.2Cr, $240K. */
export function formatMoneyShort(amount: Money | undefined, currency: string): string {
  if (amount === null || amount === undefined || amount === "") return DASH;
  const value = Number(amount);
  if (!Number.isFinite(value)) return DASH;
  const code = (currency || "INR").toUpperCase();
  try {
    return new Intl.NumberFormat(code === "INR" ? "en-IN" : "en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(value);
  } catch {
    return formatMoney(value, code);
  }
}

/** "just now", "45m", "2h", "3d", "5mo", "2y" (past); "in 2h" for future times. */
export function formatRelative(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return DASH;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return DASH;
  const diff = Math.round((now.getTime() - then) / 1000);
  const abs = Math.abs(diff);
  let text: string;
  if (abs < 60) return "just now";
  if (abs < 3600) text = `${Math.floor(abs / 60)}m`;
  else if (abs < 86400) text = `${Math.floor(abs / 3600)}h`;
  else if (abs < 86400 * 30) text = `${Math.floor(abs / 86400)}d`;
  else if (abs < 86400 * 365) text = `${Math.floor(abs / (86400 * 30))}mo`;
  else text = `${Math.floor(abs / (86400 * 365))}y`;
  return diff < 0 ? `in ${text}` : text;
}

function safeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

interface LocalParts {
  year: number;
  month: number;
  day: number;
  weekday: string;
  monthName: string;
  time: string;
}

function localParts(date: Date, tz: string): LocalParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "short",
    day: "numeric",
    weekday: "short",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const numeric = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(date)
    .split("-")
    .map(Number);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit" }).format(date);
  return { year: numeric[0], month: numeric[1], day: numeric[2], weekday: get("weekday"), monthName: get("month"), time };
}

function dayNumber(p: LocalParts): number {
  return Date.UTC(p.year, p.month - 1, p.day) / 86400000;
}

/** Due text in the viewer's timezone: "Today", "Tomorrow", "Yesterday", "Thu",
 *  "10 Mar" (+ year when it differs), with " 3:30 PM" for timed tasks.
 *  Date-only tasks are overdue from the next local day; timed ones once their time passes. */
export function formatDue(
  task: Pick<Task, "due_at" | "due_has_time">,
  tz: string,
  now: Date = new Date(),
): { text: string; overdue: boolean } {
  if (!task.due_at) return { text: "No date", overdue: false };
  const due = new Date(task.due_at);
  if (Number.isNaN(due.getTime())) return { text: "No date", overdue: false };
  const zone = safeZone(tz);
  const d = localParts(due, zone);
  const n = localParts(now, zone);
  const days = dayNumber(d) - dayNumber(n);

  let text: string;
  if (days === 0) text = "Today";
  else if (days === 1) text = "Tomorrow";
  else if (days === -1) text = "Yesterday";
  else if (days > 1 && days < 7) text = d.weekday;
  else text = d.year === n.year ? `${d.day} ${d.monthName}` : `${d.day} ${d.monthName} ${d.year}`;

  if (task.due_has_time) text = `${text} ${d.time}`;
  const overdue = task.due_has_time ? due.getTime() < now.getTime() : days < 0;
  return { text, overdue };
}
