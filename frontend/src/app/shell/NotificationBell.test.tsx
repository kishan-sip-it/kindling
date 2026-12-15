import { act, screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { qk } from "../../lib/queryKeys";
import { API, makeMe, server } from "../../test/msw";
import { makeClient, renderWithProviders } from "../../test/render";
import { NotificationBell } from "./NotificationBell";

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.useRealTimers();
  setVisibility("visible");
});

describe("NotificationBell", () => {
  it("polls unread notifications every 60 s only while the tab is visible", async () => {
    const calls: string[] = [];
    server.use(
      http.get(`${API}/notifications`, ({ request }) => {
        calls.push(new URL(request.url).search);
        return HttpResponse.json({ items: [], unread_count: 3 });
      }),
    );
    const client = makeClient();
    client.setQueryData(qk.me(), makeMe());
    renderWithProviders(<NotificationBell />, { client });

    expect(await screen.findByRole("button", { name: "Notifications, 3 unread" })).toBeInTheDocument();
    expect(calls).toEqual(["?unread=1"]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(calls).toHaveLength(2);

    setVisibility("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(180_000);
    });
    expect(calls).toHaveLength(2);
  });
});
