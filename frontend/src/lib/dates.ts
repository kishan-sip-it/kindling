// Dates in a user's timezone (spec §8): quick-add parsing for the Tasks page
// and wall-time <-> UTC helpers. Date-only tasks are due at 23:59:59 local
// time (spec §4.2 Tasks), so a parsed date without a time ends that day.

export interface QuickDue {
  title: string;
  due_at: string | null;
  due_has_time: boolean;
}

function safeZone(tz: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

/** "YYYY-MM-DD" of `date` in `tz`. */
export function localDateKey(date: Date, tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: safeZone(tz), year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Day of week of `date` in `tz` (0 = Sunday). */
function localWeekday(date: Date, tz: string): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone: safeZone(tz), weekday: "short" }).format(date);
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(name);
}

/** "YYYY-MM-DD" + `days` (calendar arithmetic, no timezone involved). */
export function addDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Offset of `tz` from UTC at instant `ms`, in milliseconds. */
function offsetAt(ms: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The instant when the wall clock in `tz` shows `dateKey` `hour`:`minute`:`second`. */
export function zonedToUtc(dateKey: string, hour: number, minute: number, tz: string, second = 0): Date {
  const zone = safeZone(tz);
  const [y, m, d] = dateKey.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour, minute, second);
  let ms = wall - offsetAt(wall, zone);
  ms = wall - offsetAt(ms, zone); // second pass settles DST edges
  return new Date(ms);
}

/** 23:59:59 of `dateKey` in `tz`, as an ISO string (a date-only due time). */
export function endOfLocalDay(dateKey: string, tz: string): string {
  return zonedToUtc(dateKey, 23, 59, tz, 59).toISOString();
}

/** Hour and minute of `date` in `tz`. */
export function localTime(date: Date, tz: string): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: safeZone(tz), hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { hour: get("hour"), minute: get("minute") };
}

const WEEKDAYS: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};

const DAY_RE = new RegExp(
  `\\b(?:(today)|(tomorrow|tmrw)|(next week)|in (\\d{1,3}) days?|(?:on |next )?(${Object.keys(WEEKDAYS).join("|")}))\\b`,
  "i",
);
// 10am, 10:30 pm, 14:30 (optionally after "at").
const TIME_RE = /(?:\bat\s+)?\b(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm)|([01]?\d|2[0-3]):([0-5]\d))\b/i;

function cut(text: string, match: RegExpExecArray): string {
  return `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`;
}

/** "Call Priya tomorrow 10am" -> title "Call Priya", due tomorrow 10:00 in `tz`.
 *  Understands today, tomorrow, weekday names (the next one, a week ahead on
 *  the same weekday), "next week" (next Monday), "in N days", and times like
 *  10am / 3:30pm / 14:30 (a time alone means today). Unparsed text is the title. */
export function parseQuickDue(text: string, now: Date, tz: string): QuickDue {
  let rest = ` ${text} `;
  let dateKey: string | null = null;
  let time: { hour: number; minute: number } | null = null;

  const timeMatch = TIME_RE.exec(rest);
  if (timeMatch) {
    let hour: number;
    let minute: number;
    if (timeMatch[3]) {
      hour = Number(timeMatch[1]);
      minute = Number(timeMatch[2] ?? 0);
      if (hour >= 1 && hour <= 12 && minute < 60) {
        if (timeMatch[3].toLowerCase() === "pm" && hour !== 12) hour += 12;
        if (timeMatch[3].toLowerCase() === "am" && hour === 12) hour = 0;
        time = { hour, minute };
      }
    } else {
      time = { hour: Number(timeMatch[4]), minute: Number(timeMatch[5]) };
    }
    if (time) rest = cut(rest, timeMatch);
  }

  const today = localDateKey(now, tz);
  const dayMatch = DAY_RE.exec(rest);
  if (dayMatch) {
    const weekday = localWeekday(now, tz);
    if (dayMatch[1]) dateKey = today;
    else if (dayMatch[2]) dateKey = addDays(today, 1);
    else if (dayMatch[3]) dateKey = addDays(today, ((8 - weekday) % 7) || 7);
    else if (dayMatch[4]) dateKey = addDays(today, Number(dayMatch[4]));
    else if (dayMatch[5]) {
      const target = WEEKDAYS[dayMatch[5].toLowerCase()];
      dateKey = addDays(today, ((target - weekday + 7) % 7) || 7);
    }
    rest = cut(rest, dayMatch);
  }

  const title = rest
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s+(?:at|on|by|due)$/i, "")
    .trim();

  if (!dateKey && !time) return { title: text.trim(), due_at: null, due_has_time: false };
  const day = dateKey ?? today;
  if (time) return { title: title || text.trim(), due_at: zonedToUtc(day, time.hour, time.minute, tz).toISOString(), due_has_time: true };
  return { title: title || text.trim(), due_at: endOfLocalDay(day, tz), due_has_time: false };
}
