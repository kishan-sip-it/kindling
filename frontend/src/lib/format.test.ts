import { describe, expect, it } from "vitest";
import { formatDue, formatMoney, formatRelative } from "./format";

describe("formatMoney", () => {
  it("uses Indian grouping for INR and drops decimals on whole amounts", () => {
    expect(formatMoney(240000, "INR")).toBe("₹2,40,000");
    expect(formatMoney("250000.00", "INR")).toBe("₹2,50,000"); // decimals may arrive as strings
  });
  it("shows exactly two decimals otherwise", () => {
    expect(formatMoney(1234567.5, "INR")).toBe("₹12,34,567.50"); // Review Focus 3
  });
  it("uses en-US grouping for other currencies", () => {
    expect(formatMoney(240000, "USD")).toBe("$240,000");
  });
  it("shows a dash for no value", () => {
    expect(formatMoney(null, "INR")).toBe("—");
    expect(formatMoney("", "INR")).toBe("—");
    expect(formatMoney("abc", "INR")).toBe("—");
  });
  it("handles the largest allowed value and odd currency codes", () => {
    expect(formatMoney(9999999999.99, "INR")).toBe("₹9,99,99,99,999.99");
    expect(formatMoney(1200, "ZZZ")).toContain("1,200");
  });
});

describe("formatRelative", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  it("gives short relative times", () => {
    expect(formatRelative("2026-03-10T10:00:00Z", now)).toBe("2h");
    expect(formatRelative("2026-03-10T11:59:40Z", now)).toBe("just now");
    expect(formatRelative("2026-03-10T11:15:00Z", now)).toBe("45m");
    expect(formatRelative("2026-03-07T12:00:00Z", now)).toBe("3d");
  });
});

describe("formatDue", () => {
  it("reads a date-only task in the owner's timezone", () => {
    expect(
      formatDue({ due_at: "2026-03-10T18:29:59Z", due_has_time: false }, "Asia/Kolkata", new Date("2026-03-11T03:00:00Z")),
    ).toEqual({ text: "Yesterday", overdue: true });
  });
  it("keeps a date-only task due today until the end of the local day", () => {
    // 00:30 IST on 10 March; the task is due 23:59:59 IST that day (Review Focus 1)
    expect(
      formatDue({ due_at: "2026-03-10T18:29:59Z", due_has_time: false }, "Asia/Kolkata", new Date("2026-03-09T19:00:00Z")),
    ).toEqual({ text: "Today", overdue: false });
  });
  it("marks a timed task overdue once its time passes", () => {
    const due = formatDue({ due_at: "2026-03-10T09:00:00Z", due_has_time: true }, "UTC", new Date("2026-03-10T10:00:00Z"));
    expect(due.overdue).toBe(true);
    expect(due.text).toMatch(/^Today 9:00/);
  });
  it("says Tomorrow and No date", () => {
    expect(
      formatDue({ due_at: "2026-03-11T18:29:59Z", due_has_time: false }, "Asia/Kolkata", new Date("2026-03-10T06:00:00Z")).text,
    ).toBe("Tomorrow");
    expect(formatDue({ due_at: null, due_has_time: false }, "UTC")).toEqual({ text: "No date", overdue: false });
  });
});
