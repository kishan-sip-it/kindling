import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { qk } from "../../lib/queryKeys";
import { setViewport } from "../../test/fixtures";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { ImportPage } from "./ImportPage";

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

function LeadsProbe() {
  const location = useLocation();
  return <p>Leads at {location.pathname + location.search}</p>;
}

function renderImport() {
  restore = setViewport(1366);
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe());
  return renderWithProviders(
    <Routes>
      <Route path="/leads/import" element={<ImportPage />} />
      <Route path="/leads" element={<LeadsProbe />} />
    </Routes>,
    { client, path: "/leads/import" },
  );
}

/** 300 rows: 293 new, 5 duplicates (email has "dup"), 2 without an email. */
function sampleCsv(): string {
  const lines = ["\uFEFFFull Name;E-mail;Mobile;Notes"];
  for (let i = 0; i < 300; i += 1) {
    const email = i < 2 ? "" : i < 7 ? `dup${i}@example.com` : `lead${i}@example.com`;
    lines.push(`Lead ${i};${email};+91 98765 ${String(10000 + i)};"Hello\nthere"`);
  }
  return lines.join("\n");
}

interface Batch {
  rows: Array<Record<string, string | null>>;
  mapping: Record<string, string>;
  dry_run: boolean;
  on_duplicate: string;
}

function importHandler(batches: Batch[]) {
  return http.post(`${API}/leads/import`, async ({ request }) => {
    const body = (await request.json()) as Batch;
    batches.push(body);
    const emailColumn = Object.keys(body.mapping).find((c) => body.mapping[c] === "email")!;
    const results = body.rows.map((row, i) => {
      const email = row[emailColumn] ?? "";
      if (!email) return { row: i, status: "error", errors: ["email_required"], lead_id: null };
      if (email.includes("dup")) return { row: i, status: "duplicate", errors: [], lead_id: "dup-lead" };
      return { row: i, status: "created", errors: [], lead_id: `lead-${i}` };
    });
    return HttpResponse.json({ results, tag: body.dry_run ? null : { id: "tag-imp", name: "import-2026-03-11" } });
  });
}

async function upload(user: ReturnType<typeof userEvent.setup>, file: File) {
  await user.upload(screen.getByLabelText("CSV file"), file);
}

describe("Import wizard", () => {
  it("maps, previews with dry runs per batch, imports and links to the new leads", async () => {
    const batches: Batch[] = [];
    server.use(importHandler(batches));
    const user = userEvent.setup();
    renderImport();

    await upload(user, new File([sampleCsv()], "leads.csv", { type: "text/csv" }));

    // Map step: guessed targets and a sample value per column.
    const map = await screen.findByRole("table", { name: "Column mapping" });
    expect(within(map).getByRole("combobox", { name: "Field for Full Name" })).toHaveValue("name");
    expect(within(map).getByRole("combobox", { name: "Field for E-mail" })).toHaveValue("email");
    expect(within(map).getByRole("combobox", { name: "Field for Mobile" })).toHaveValue("phone");
    expect(within(map).getByRole("combobox", { name: "Field for Notes" })).toHaveValue("message");
    expect(within(map).getByText("Lead 0")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Check rows" }));
    expect(await screen.findByText("New 293 · Duplicate 5 · Error 2")).toBeInTheDocument();
    expect(batches).toHaveLength(2);
    expect(batches.every((b) => b.dry_run)).toBe(true);
    expect(batches.map((b) => b.rows.length)).toEqual([250, 50]);
    expect(batches[0]!.mapping).toEqual({ "Full Name": "name", "E-mail": "email", Mobile: "phone", Notes: "message" });
    expect(screen.getByRole("button", { name: "Download errors as CSV" })).toBeInTheDocument();

    batches.length = 0;
    await user.click(screen.getByRole("button", { name: "Import 293 leads" }));
    expect(await screen.findByText("293 leads imported")).toBeInTheDocument();
    expect(batches).toHaveLength(2);
    expect(batches.every((b) => !b.dry_run && b.on_duplicate === "skip")).toBe(true);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
    await user.click(screen.getByRole("link", { name: "View them" }));
    expect(await screen.findByText("Leads at /leads?tag=tag-imp")).toBeInTheDocument();
  });

  it("refuses files over 2 MB", async () => {
    const user = userEvent.setup();
    renderImport();
    await upload(user, new File(["x".repeat(2 * 1024 * 1024 + 1)], "big.csv", { type: "text/csv" }));
    expect(await screen.findByText("This file is over 2 MB. Split it and import the parts.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Column mapping" })).toBeNull();
  });

  it("needs name and email mapped before checking rows", async () => {
    const user = userEvent.setup();
    renderImport();
    await upload(user, new File(["Who,Where\nPriya,Pune\n"], "odd.csv", { type: "text/csv" }));
    await screen.findByRole("table", { name: "Column mapping" });
    await user.click(screen.getByRole("button", { name: "Check rows" }));
    expect(await screen.findByText("Map a column to Name and one to Email.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/^New \d+/)).toBeNull());
  });
});
