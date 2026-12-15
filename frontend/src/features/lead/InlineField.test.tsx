import { useQuery } from "@tanstack/react-query";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { api } from "../../lib/api";
import { qk } from "../../lib/queryKeys";
import type { LeadDetail } from "../../lib/types";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { makeLead } from "../../test/fixtures";
import { usePatchLead } from "../leads/leadMutations";
import { InlineField } from "./InlineField";

const lead: LeadDetail = { ...makeLead({ name: "Priya Sharma", company: "Acme Solar" }), created_by: null, open_tasks: [] };

function CompanyField() {
  const { data } = useQuery({ queryKey: qk.lead(lead.id), queryFn: () => api.get<LeadDetail>(`/api/leads/${lead.id}`), initialData: lead });
  const patch = usePatchLead();
  return <InlineField label="Company" value={data.company ?? ""} onSave={(company) => patch.mutateAsync({ lead: data, changes: { company } })} />;
}

function renderField() {
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe());
  return renderWithProviders(<CompanyField />, { client });
}

let serverCompany = "Acme Solar";
beforeEach(() => {
  serverCompany = "Acme Solar";
  server.use(http.get(`${API}/leads/:id`, () => HttpResponse.json({ ...lead, company: serverCompany })));
});

describe("InlineField", () => {
  it("saves on blur and shows 'Saved'", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.patch(`${API}/leads/:id`, async ({ request }) => {
        const body = await request.json();
        bodies.push(body);
        serverCompany = "Acme Power";
        return HttpResponse.json({ ...lead, company: serverCompany });
      }),
    );
    renderField();
    const user = userEvent.setup();
    const input = screen.getByRole("textbox", { name: "Company" });
    await user.clear(input);
    await user.type(input, "Acme Power");
    await user.tab();
    expect(await screen.findByText("Saved")).toBeInTheDocument();
    expect(bodies).toEqual([{ company: "Acme Power" }]);
    expect(input).toHaveValue("Acme Power");
  });

  it("does not save when nothing changed", async () => {
    renderField();
    const user = userEvent.setup();
    await user.click(screen.getByRole("textbox", { name: "Company" }));
    await user.tab();
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("rolls back and shows the server message on a 422", async () => {
    server.use(
      http.patch(`${API}/leads/:id`, () =>
        HttpResponse.json(
          { error: { code: "validation_error", message: "Use at most 255 characters.", field: "company" }, request_id: "r1" },
          { status: 422 },
        ),
      ),
    );
    renderField();
    const user = userEvent.setup();
    const input = screen.getByRole("textbox", { name: "Company" });
    await user.clear(input);
    await user.type(input, "Too long{Enter}");
    await waitFor(() => expect(input).toHaveValue("Acme Solar"));
    expect(screen.getAllByText("Use at most 255 characters.").length).toBeGreaterThan(0);
    expect(input).toHaveAccessibleDescription("Use at most 255 characters.");
    expect(screen.queryByText("Saved")).not.toBeInTheDocument();
  });

  it("Escape puts the saved value back without saving", async () => {
    renderField();
    const user = userEvent.setup();
    const input = screen.getByRole("textbox", { name: "Company" });
    await user.clear(input);
    await user.type(input, "Oops{Escape}");
    expect(input).toHaveValue("Acme Solar");
  });
});
