import { describe, expect, it } from "vitest";
import { endOfLocalDay, parseQuickDue, zonedToUtc } from "./dates";

// Wed 2026-03-11 10:00 IST
const now = new Date("2026-03-11T04:30:00.000Z");
const tz = "Asia/Kolkata";

describe("parseQuickDue", () => {
  it("parses spec examples", () => {
    expect(parseQuickDue("Call Priya tomorrow 10am", now, "Asia/Kolkata")).toEqual({
      title: "Call Priya",
      due_at: "2026-03-12T04:30:00.000Z",
      due_has_time: true,
    });
    expect(parseQuickDue("Send deck friday", now, tz)).toMatchObject({ title: "Send deck", due_has_time: false });
    expect(parseQuickDue("Send deck friday", now, tz).due_at).toBe("2026-03-13T18:29:59.000Z");
    expect(parseQuickDue("Follow up in 3 days", now, tz).title).toBe("Follow up");
    expect(parseQuickDue("Ping at 14:30", now, tz)).toMatchObject({ due_at: "2026-03-11T09:00:00.000Z", due_has_time: true });
    expect(parseQuickDue("Plan Q3", now, tz)).toEqual({ title: "Plan Q3", due_at: null, due_has_time: false });
  });

  it("handles today, next week, in N days and pm times", () => {
    expect(parseQuickDue("Email Tom today", now, tz).due_at).toBe("2026-03-11T18:29:59.000Z");
    expect(parseQuickDue("Review next week", now, tz)).toMatchObject({ title: "Review", due_at: "2026-03-16T18:29:59.000Z" });
    expect(parseQuickDue("Follow up in 3 days", now, tz).due_at).toBe("2026-03-14T18:29:59.000Z");
    expect(parseQuickDue("Demo mon 3:30pm", now, tz)).toMatchObject({ title: "Demo", due_at: "2026-03-16T10:00:00.000Z" });
    expect(parseQuickDue("Call wed", now, tz).due_at).toBe("2026-03-18T18:29:59.000Z");
    expect(parseQuickDue("Pay 12am bill tomorrow", now, tz).due_at).toBe("2026-03-11T18:30:00.000Z");
  });

  it("does not eat words that only contain a keyword", () => {
    expect(parseQuickDue("Sunday school deck", now, tz).title).toBe("school deck");
    expect(parseQuickDue("Fix monitor", now, tz)).toEqual({ title: "Fix monitor", due_at: null, due_has_time: false });
  });
});

describe("zoned helpers", () => {
  it("converts wall time to UTC", () => {
    expect(zonedToUtc("2026-03-12", 10, 0, tz).toISOString()).toBe("2026-03-12T04:30:00.000Z");
    expect(endOfLocalDay("2026-03-10", tz)).toBe("2026-03-10T18:29:59.000Z");
    expect(zonedToUtc("2026-07-01", 9, 0, "America/New_York").toISOString()).toBe("2026-07-01T13:00:00.000Z");
  });
});
