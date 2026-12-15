import { QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { RouterProvider, Route, Routes, createMemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { routes } from "../../app/router";
import { qk } from "../../lib/queryKeys";
import type { Me } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { TooltipProvider } from "../../ui/Tooltip";
import { Landing } from "../public/Landing";
import { Login } from "./Login";

const INVALID = "That email and password don't match. Try again, or ask your admin to reset your password.";

const errorBody = (code: string, message = "server text") => ({ error: { code, message, field: null }, request_id: "req-1" });

function Where() {
  const location = useLocation();
  return <h1>{`At ${location.pathname}${location.search}`}</h1>;
}

function renderLogin(path: string, me: Me | null = null) {
  const client = makeClient();
  client.setQueryData(qk.me(), me);
  const view = renderWithProviders(
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/today" element={<h1>Today page</h1>} />
      <Route path="*" element={<Where />} />
    </Routes>,
    { client, path },
  );
  return { ...view, client };
}

async function signIn(email = "asha@example.com", password = "a-good-password") {
  await userEvent.type(screen.getByLabelText("Email"), email);
  await userEvent.type(screen.getByLabelText("Password"), password);
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
}

describe("Login", () => {
  it("labels the fields for password managers", () => {
    renderLogin("/login");
    expect(screen.getByLabelText("Email")).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
    expect(screen.getByRole("button", { name: "Try the live demo" })).toBeInTheDocument();
  });

  it("shows the no-blame copy on 401 invalid_credentials", async () => {
    server.use(http.post(`${API}/auth/login`, () => HttpResponse.json(errorBody("invalid_credentials"), { status: 401 })));
    renderLogin("/login");
    await signIn();
    expect(await screen.findByText(INVALID)).toBeInTheDocument();
  });

  it("shows the deactivated copy", async () => {
    server.use(http.post(`${API}/auth/login`, () => HttpResponse.json(errorBody("account_deactivated"), { status: 403 })));
    renderLogin("/login");
    await signIn();
    expect(await screen.findByText("This account is turned off. Ask your admin to turn it back on.")).toBeInTheDocument();
  });

  it("shows the rate-limited copy with the minutes to wait", async () => {
    server.use(
      http.post(`${API}/auth/login`, () =>
        HttpResponse.json(errorBody("rate_limited"), { status: 429, headers: { "Retry-After": "230" } }),
      ),
    );
    renderLogin("/login");
    await signIn();
    expect(await screen.findByText("Too many tries. Wait 4 minutes and try again.")).toBeInTheDocument();
  });

  it("navigates to next on success", async () => {
    let body: unknown = null;
    const me = makeMe();
    server.use(
      http.post(`${API}/auth/login`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ user: me });
      }),
    );
    const { client } = renderLogin(`/login?next=${encodeURIComponent("/leads?owner=me")}`);
    await signIn("  Asha@Example.com ", "a-good-password");
    expect(await screen.findByRole("heading", { name: "At /leads?owner=me" })).toBeInTheDocument();
    expect(body).toEqual({ email: "Asha@Example.com", password: "a-good-password" });
    expect((client.getQueryData(qk.me()) as Me).id).toBe(me.id);
  });

  it.each(["//evil.example", "https://evil.example"])("ignores next=%s and goes to /today", async (next) => {
    server.use(http.post(`${API}/auth/login`, () => HttpResponse.json({ user: makeMe() })));
    renderLogin(`/login?next=${encodeURIComponent(next)}`);
    await signIn();
    expect(await screen.findByRole("heading", { name: "Today page" })).toBeInTheDocument();
  });

  it("sends a signed-in user from / and /login to /today", () => {
    renderLogin("/login", makeMe());
    expect(screen.getByRole("heading", { name: "Today page" })).toBeInTheDocument();
  });

  it("sends a signed-in user from / to /today", () => {
    renderLogin("/", makeMe());
    expect(screen.getByRole("heading", { name: "Today page" })).toBeInTheDocument();
  });
});

describe("Forced password change", () => {
  it("routes a must_change_password user to /change-password and keeps /today closed", async () => {
    const pending = makeMe({ must_change_password: true });
    const done = makeMe({ must_change_password: false });
    let changeBody: unknown = null;
    server.use(
      http.post(`${API}/auth/login`, () => HttpResponse.json({ user: pending })),
      http.post(`${API}/me/password`, async ({ request }) => {
        changeBody = await request.json();
        return HttpResponse.json({ user: done });
      }),
      http.get(`${API}/today`, () =>
        HttpResponse.json({
          kpis: { open_pipeline_value: 0, new_this_week: 0, won_this_month_value: 0, overdue_tasks: 0, currency: "INR" },
          overdue: [], overdue_total: 0, due_today: [], due_today_total: 0, waiting: [], waiting_total: 0,
          triage: [], triage_total: 0, going_cold: [], going_cold_total: 0, no_next_step: [], no_next_step_total: 0,
        }),
      ),
      http.get(`${API}/notifications`, () => HttpResponse.json({ items: [], unread_count: 0 })),
    );
    const client = makeClient();
    client.setQueryData(qk.me(), null);
    const router = createMemoryRouter(routes, { initialEntries: ["/login"] });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>,
    );

    await userEvent.type(screen.getByLabelText("Email"), "new@example.com");
    await userEvent.type(screen.getByLabelText("Password"), "ONE-TIME-pass-1");
    await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Choose your own password" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/change-password");

    await router.navigate("/today");
    expect(await screen.findByRole("heading", { name: "Choose your own password" })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/change-password");

    // The one-time password from sign-in is reused, so only New + Confirm are asked.
    expect(screen.queryByLabelText(/One-time password/)).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New password"), "kindling-is-warm");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "kindling-is-cold");
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText("The two passwords don't match.")).toBeInTheDocument();
    expect(changeBody).toBeNull();

    await userEvent.clear(screen.getByLabelText("Confirm new password"));
    await userEvent.type(screen.getByLabelText("Confirm new password"), "kindling-is-warm");
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/today"));
    expect(changeBody).toEqual({ current_password: "ONE-TIME-pass-1", new_password: "kindling-is-warm" });
  });

  it("asks for the one-time password when it was not just typed, and shows server errors on the field", async () => {
    server.use(
      http.post(`${API}/me/password`, () =>
        HttpResponse.json(
          { error: { code: "too_common", message: "That password is too common. Pick something less guessable.", field: "new_password" }, request_id: "r" },
          { status: 422 },
        ),
      ),
    );
    const client = makeClient();
    client.setQueryData(qk.me(), makeMe({ must_change_password: true }));
    const router = createMemoryRouter(routes, { initialEntries: ["/change-password"] });
    render(
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await userEvent.type(await screen.findByLabelText("One-time password"), "OTP-123456789");
    await userEvent.type(screen.getByLabelText("New password"), "password1234");
    await userEvent.type(screen.getByLabelText("Confirm new password"), "password1234");
    await userEvent.click(screen.getByRole("button", { name: "Save password" }));
    expect(await screen.findByText("That password is too common. Pick something less guessable.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/change-password");
  });
});

describe("DemoButton", () => {
  it("starts a demo: sets me and opens /today", async () => {
    const demo = makeMe({ full_name: "You (Demo admin)", workspace: { id: "d1", name: "Demo · Acme Solar", is_demo: true, expires_at: null, settings: {} } });
    server.use(http.post(`${API}/demo`, () => HttpResponse.json({ user: demo })));
    const { client } = renderLogin("/login");
    await userEvent.click(screen.getByRole("button", { name: "Try the live demo" }));
    expect(await screen.findByRole("heading", { name: "Today page" })).toBeInTheDocument();
    expect((client.getQueryData(qk.me()) as Me).workspace.is_demo).toBe(true);
  });

  it("says the demo is busy on 503", async () => {
    server.use(http.post(`${API}/demo`, () => HttpResponse.json(errorBody("demo_busy"), { status: 503 })));
    renderLogin("/login");
    await userEvent.click(screen.getByRole("button", { name: "Try the live demo" }));
    expect(await screen.findByText("The demo is busy. Try again in a minute.")).toBeInTheDocument();
  });
});
