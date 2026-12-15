import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leadFiltersToParams, parseLeadFilters } from "../../lib/useUrlFilters";
import { SEARCH_DEBOUNCE_MS, useSearchBox } from "./useSearchBox";

const sorted = (qs: string) => [...new URLSearchParams(qs)].map(([k, v]) => `${k}=${v}`).sort();

describe("lead filters in the URL", () => {
  it("round-trips status, owner, q, sort and view", () => {
    const qs = "status=new&status=won&owner=me&q=acme&sort=-value&view=stale";
    const filters = parseLeadFilters(new URLSearchParams(qs));
    expect(filters).toEqual({ status: ["new", "won"], owner: "me", q: "acme", sort: "-value", view: "stale" });
    expect(sorted(leadFiltersToParams(filters).toString())).toEqual(sorted(qs));
  });

  it("drops defaults (sort -created_at, archived 0, page 1)", () => {
    expect(parseLeadFilters(new URLSearchParams("owner=me&sort=-created_at&archived=0&page=1"))).toEqual({ owner: "me" });
    expect(leadFiltersToParams({ owner: "me", sort: "-created_at", archived: "0", page: 1 }).toString()).toBe("owner=me");
    expect(leadFiltersToParams({ archived: "only", page: 2 }).toString()).toBe("archived=only&page=2");
  });
});

describe("useSearchBox", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("updates the URL 300 ms after the last keystroke, not before", () => {
    vi.useFakeTimers();
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: ["/leads?status=new"] }, children);
    const { result } = renderHook(() => ({ box: useSearchBox(), location: useLocation() }), { wrapper });
    const q = () => new URLSearchParams(result.current.location.search).get("q");

    act(() => result.current.box[1]("ac"));
    act(() => {
      vi.advanceTimersByTime(200);
    });
    act(() => result.current.box[1]("acme"));
    expect(result.current.box[0]).toBe("acme");
    act(() => {
      vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    });
    expect(q()).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(q()).toBe("acme");
    expect(new URLSearchParams(result.current.location.search).getAll("status")).toEqual(["new"]);
  });

  it("follows the URL when filters are cleared elsewhere", () => {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(MemoryRouter, { initialEntries: ["/leads?q=acme"] }, children);
    const { result } = renderHook(() => useSearchBox(), { wrapper });
    expect(result.current[0]).toBe("acme");
  });
});
