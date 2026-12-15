import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { parseLeadFilters, useUrlFilters } from "./useUrlFilters";

describe("useUrlFilters", () => {
  it("parses repeatable, numeric and string params and drops unknown stages", () => {
    const f = parseLeadFilters(new URLSearchParams("status=new&status=won&status=bogus&owner=me&value_min=1000&q=priya&page=2"));
    expect(f).toEqual({ status: ["new", "won"], owner: "me", value_min: 1000, q: "priya", page: 2 });
  });

  it("merges updates into the URL, drops empty values, resets the page and keeps other params", () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={["/leads?status=new&page=3&lead=abc"]}>{children}</MemoryRouter>
    );
    const { result } = renderHook(() => ({ filters: useUrlFilters(), location: useLocation() }), { wrapper });
    expect(result.current.filters[0]).toEqual({ status: ["new"], page: 3 });

    act(() => result.current.filters[1]({ owner: "me", status: [] }));
    expect(result.current.filters[0]).toEqual({ owner: "me" });
    expect(new URLSearchParams(result.current.location.search).get("lead")).toBe("abc");

    act(() => result.current.filters[1]({ page: 2 }));
    expect(result.current.filters[0]).toEqual({ owner: "me", page: 2 });
  });
});
