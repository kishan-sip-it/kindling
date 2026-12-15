import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { API, server } from "../../test/msw";
import { renderWithProviders } from "../../test/render";
import { HostedForm } from "./HostedForm";

function renderForm(path: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/f/:formKey" element={<HostedForm />} />
      <Route path="/contact" element={<HostedForm formKey="main" />} />
    </Routes>,
    { path },
  );
}

function formHandlers(key = "abc", name = "Acme Solar") {
  const posted: Record<string, unknown>[] = [];
  server.use(
    http.get(`${API}/public/forms/${key}`, () => HttpResponse.json({ workspace_name: name, issued_at_token: "tok-123" })),
    http.post(`${API}/public/forms/${key}/leads`, async ({ request }) => {
      posted.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ ok: true }, { status: 202 });
    }),
  );
  return posted;
}

const field = (name: string) => screen.getByRole("textbox", { name });

describe("HostedForm", () => {
  it("sends the token, an empty honeypot and the page's UTM params; success and Send another", async () => {
    const posted = formHandlers();
    renderForm("/f/abc?utm_source=google&utm_medium=cpc&utm_campaign=spring");
    expect(await screen.findByText("Acme Solar")).toBeInTheDocument();
    expect(screen.getByText("Tell us what you need. We reply within one working day.")).toBeInTheDocument();

    await userEvent.type(field("Name"), "Priya Sharma");
    await userEvent.type(field("Email"), "priya@example.com");
    await userEvent.type(field("Company (optional)"), "Sunrise Rooftops");
    await userEvent.click(screen.getByRole("radio", { name: "11–50" }));
    await userEvent.type(field("Message (optional)"), "Need a quote for 40 kW.");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Thanks, Priya. We've got it.")).toBeInTheDocument();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      name: "Priya Sharma",
      email: "priya@example.com",
      company: "Sunrise Rooftops",
      company_size: "11-50",
      message: "Need a quote for 40 kW.",
      t: "tok-123",
      website: "",
      utm_source: "google",
      utm_medium: "cpc",
      utm_campaign: "spring",
      landing_path: "/f/abc",
    });

    await userEvent.click(screen.getByRole("button", { name: "Send another" }));
    expect(field("Name")).toHaveValue("");
    expect(field("Email")).toHaveValue("");
    expect(screen.getByRole("radio", { name: "11–50" })).not.toBeChecked();
  });

  it("shows the email error on blur and clears it while typing", async () => {
    formHandlers();
    renderForm("/f/abc");
    await screen.findByText("Acme Solar");
    await userEvent.type(field("Email"), "priya@");
    expect(screen.queryByText("Enter an email like name@company.com.")).not.toBeInTheDocument();
    await userEvent.tab();
    expect(await screen.findByText("Enter an email like name@company.com.")).toBeInTheDocument();
    expect(field("Email")).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(field("Email"), "e");
    expect(screen.queryByText("Enter an email like name@company.com.")).not.toBeInTheDocument();
  });

  it("does not send with missing required fields", async () => {
    const posted = formHandlers();
    renderForm("/f/abc");
    await screen.findByText("Acme Solar");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByText("Enter your name.")).toBeInTheDocument();
    expect(screen.getByText("Enter an email like name@company.com.")).toBeInTheDocument();
    expect(posted).toHaveLength(0);
  });

  it("with ?embed=1 shows only the form and posts its height to the parent", async () => {
    formHandlers();
    const spy = vi.spyOn(window.parent, "postMessage").mockImplementation(() => {});
    renderForm("/f/abc?embed=1");
    await screen.findByRole("button", { name: "Send" });
    await waitFor(() =>
      expect(spy).toHaveBeenCalledWith(expect.objectContaining({ type: "kindling:height", height: expect.any(Number) }), "*"),
    );
    expect(screen.queryByText("What happens next")).not.toBeInTheDocument();
  });

  it("/contact loads the main form", async () => {
    formHandlers("main", "Kindling");
    renderForm("/contact");
    expect(await screen.findByText("Kindling")).toBeInTheDocument();
    expect(screen.getByText("What happens next")).toBeInTheDocument();
  });

  it("explains a dead form link", async () => {
    server.use(
      http.get(`${API}/public/forms/gone`, () =>
        HttpResponse.json(
          { error: { code: "form_not_found", message: "x", field: null }, request_id: "r" },
          { status: 404 },
        ),
      ),
    );
    renderForm("/f/gone");
    expect(await screen.findByText("This form link doesn't work any more. Ask for a new one.")).toBeInTheDocument();
  });
});
