import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API, server } from "../test/msw";
import { api, ApiError, setPasswordChangeHandler, setUnauthorizedHandler } from "./api";

afterEach(() => {
  setUnauthorizedHandler(null);
  setPasswordChangeHandler(null);
});

describe("api", () => {
  it("sends X-Kindling on unsafe methods and parses error shape", async () => {
    const seen: Record<string, string | null> = {};
    server.use(
      http.get(`${API}/leads`, ({ request }) => {
        seen.get = request.headers.get("X-Kindling");
        seen.query = new URL(request.url).search;
        return HttpResponse.json({ items: [] });
      }),
      http.post(`${API}/leads/abc/archive`, ({ request }) => {
        seen.post = request.headers.get("X-Kindling");
        return HttpResponse.json(
          { error: { code: "lead_not_found", message: "This lead doesn't exist.", field: null }, request_id: "req-123" },
          { status: 404 },
        );
      }),
    );

    await api.get("/api/leads", { status: ["new", "won"], owner: "me", q: undefined, page: 2 });
    expect(seen.get).toBeNull();
    expect(seen.query).toBe("?status=new&status=won&owner=me&page=2");

    const err = await api.post("/api/leads/abc/archive").catch((e: unknown) => e);
    expect(seen.post).toBe("1");
    expect(err).toBeInstanceOf(ApiError);
    const apiErr = err as ApiError;
    expect(apiErr.status).toBe(404);
    expect(apiErr.code).toBe("lead_not_found");
    expect(apiErr.message).toBe("This lead doesn't exist.");
    expect(apiErr.field).toBeNull();
    expect(apiErr.requestId).toBe("req-123");
  });

  it("sends JSON bodies and returns parsed JSON; 204 gives undefined", async () => {
    server.use(
      http.patch(`${API}/leads/1`, async ({ request }) => HttpResponse.json({ got: await request.json() })),
      http.delete(`${API}/tags/1`, () => new HttpResponse(null, { status: 204 })),
    );
    await expect(api.patch("/api/leads/1", { name: "Priya" })).resolves.toEqual({ got: { name: "Priya" } });
    await expect(api.del("/api/tags/1")).resolves.toBeUndefined();
  });

  it("calls the unauthorized handler on 401", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    server.use(
      http.get(`${API}/today`, () =>
        HttpResponse.json({ error: { code: "not_authenticated", message: "Sign in.", field: null }, request_id: "r" }, { status: 401 }),
      ),
    );
    await expect(api.get("/api/today")).rejects.toMatchObject({ status: 401, code: "not_authenticated" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("does not call the unauthorized handler for a failed sign-in or a quiet request", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    const body = { error: { code: "invalid_credentials", message: "No match.", field: null }, request_id: "r" };
    server.use(
      http.post(`${API}/auth/login`, () => HttpResponse.json(body, { status: 401 })),
      http.get(`${API}/me`, () => HttpResponse.json(body, { status: 401 })),
    );
    await expect(api.post("/api/auth/login", { email: "a@b.c", password: "x" })).rejects.toMatchObject({ status: 401 });
    await expect(api.get("/api/me", undefined, { quiet401: true })).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("sends a 403 password_change_required to the password-change handler", async () => {
    const onPasswordChange = vi.fn();
    setPasswordChangeHandler(onPasswordChange);
    server.use(
      http.get(`${API}/leads`, () =>
        HttpResponse.json(
          { error: { code: "password_change_required", message: "Choose a new password.", field: null }, request_id: "r" },
          { status: 403 },
        ),
      ),
    );
    await expect(api.get("/api/leads")).rejects.toMatchObject({ code: "password_change_required" });
    expect(onPasswordChange).toHaveBeenCalledTimes(1);
  });

  it("turns a network failure and a non-JSON 500 into ApiError without leaking text", async () => {
    server.use(
      http.get(`${API}/a`, () => HttpResponse.error()),
      http.get(`${API}/b`, () => new HttpResponse("Traceback: boom", { status: 500, headers: { "X-Request-ID": "rid9" } })),
    );
    await expect(api.get("/api/a")).rejects.toMatchObject({ status: 0, code: "network" });
    const err = (await api.get("/api/b").catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe("internal");
    expect(err.requestId).toBe("rid9");
    expect(err.message).not.toContain("Traceback");
  });
});
