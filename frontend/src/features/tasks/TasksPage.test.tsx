import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";
import { AppShell } from "../../app/shell/AppShell";
import { qk } from "../../lib/queryKeys";
import type { Task } from "../../lib/types";
import { TEAM, makeTask, setViewport } from "../../test/fixtures";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { TasksPage } from "./TasksPage";

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

const overdue = makeTask({ title: "Call Priya", bucket: "overdue", due_at: "2026-03-01T18:29:59Z" });
const later = makeTask({ title: "Plan Q3", bucket: "none", due_at: null });

function renderTasks(tasks: Task[] = [overdue, later], width = 1366, path = "/tasks") {
  server.use(
    http.get(`${API}/tasks`, () => HttpResponse.json({ items: tasks, total: tasks.length, page: 1, page_size: 100 })),
    http.get(`${API}/users`, () => HttpResponse.json(TEAM)),
    http.get(`${API}/today`, () => HttpResponse.json({ kpis: { overdue_tasks: 0 }, overdue_total: 0, waiting_total: 0 })),
    http.get(`${API}/notifications`, () => HttpResponse.json({ items: [], unread_count: 0 })),
  );
  restore = setViewport(width);
  const client = makeClient();
  client.setQueryData(qk.me(), makeMe());
  return renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/tasks" element={<TasksPage />} />
        <Route path="/today" element={<h1>Today page</h1>} />
      </Route>
    </Routes>,
    { client, path },
  );
}

describe("Tasks page", () => {
  it("groups tasks and shows the empty state", async () => {
    renderTasks();
    expect(await screen.findByRole("region", { name: /Overdue/ })).toHaveTextContent("Call Priya");
    expect(screen.getByRole("region", { name: /No date/ })).toHaveTextContent("Plan Q3");
  });

  it("shows the empty copy", async () => {
    renderTasks([]);
    expect(await screen.findByText("No tasks here. Add one above.")).toBeInTheDocument();
  });

  it("quick add sends the parsed title and due date", async () => {
    let body: Record<string, unknown> | null = null;
    server.use(
      http.post(`${API}/tasks`, async ({ request }) => {
        body = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(makeTask({ title: "Call Priya" }), { status: 201 });
      }),
    );
    renderTasks();
    const input = await screen.findByLabelText("Quick add");
    await userEvent.type(input, "Call Priya tomorrow 10am{Enter}");
    await waitFor(() => expect(body).toMatchObject({ title: "Call Priya", due_has_time: true }));
    expect(typeof body!.due_at).toBe("string");
  });

  it("task sheet links to the task's calendar file", async () => {
    renderTasks([overdue], 390);
    await userEvent.click(await screen.findByRole("button", { name: "Call Priya" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("link", { name: "Add to calendar" })).toHaveAttribute("href", `/api/tasks/${overdue.id}.ics`);
  });

  it("+ New, Task opens the new-task sheet", async () => {
    renderTasks([], 1366, "/today");
    const rail = screen.getByRole("complementary");
    await userEvent.click(within(rail).getByRole("button", { name: /New/ }));
    await userEvent.click(await screen.findByRole("menuitem", { name: /Task/ }));
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeInTheDocument();
  });

  it("the t shortcut opens the new-task sheet", async () => {
    renderTasks([], 1366, "/today");
    await userEvent.keyboard("t");
    expect(await screen.findByRole("dialog", { name: "New task" })).toBeInTheDocument();
  });
});
