import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { api } from "../lib/api";
import { qk } from "../lib/queryKeys";
import { http, HttpResponse } from "msw";
import { API, server } from "../test/msw";
import { clearLegacyStorage, installSessionHandlers } from "./boot";

describe("boot", () => {
  it("clears only the v1 leadflow_* keys", () => {
    localStorage.setItem("leadflow_token", "x");
    localStorage.setItem("leadflow_user", "y");
    localStorage.setItem("other", "z");
    clearLegacyStorage();
    expect(localStorage.getItem("leadflow_token")).toBeNull();
    expect(localStorage.getItem("leadflow_user")).toBeNull();
    expect(localStorage.getItem("other")).toBe("z");
  });

  it("on 401 clears the cache and goes to /login?next=<path>", async () => {
    const client = new QueryClient();
    client.setQueryData(qk.leads({}), { items: [] });
    const navigate = vi.fn();
    installSessionHandlers(client, { navigate, state: { location: { pathname: "/leads", search: "?owner=me", hash: "" } } });
    server.use(http.get(`${API}/leads`, () => HttpResponse.json({ error: { code: "not_authenticated", message: "x" } }, { status: 401 })));
    await expect(api.get("/api/leads")).rejects.toMatchObject({ status: 401 });
    expect(client.getQueryData(qk.leads({}))).toBeUndefined();
    expect(client.getQueryData(qk.me())).toBeNull();
    expect(navigate).toHaveBeenCalledWith("/login?next=%2Fleads%3Fowner%3Dme", { replace: true });
  });
});
