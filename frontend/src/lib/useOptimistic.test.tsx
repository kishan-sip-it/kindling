import { act, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { API, server } from "../test/msw";
import { makeClient, Providers } from "../test/render";
import { api, setUnauthorizedHandler } from "./api";
import { qk } from "./queryKeys";
import { useOptimistic } from "./useOptimistic";

type Column = { status: string; items: { id: string; name: string }[] };

const board = (): Column[] => [
  { status: "new", items: [{ id: "L1", name: "Tom Reeves" }] },
  { status: "qualified", items: [] },
];

function moveCard(old: Column[] | undefined, id: string, to: string): Column[] | undefined {
  if (!old) return old;
  const card = old.flatMap((c) => c.items).find((i) => i.id === id);
  if (!card) return old;
  return old.map((c) => ({
    ...c,
    items: c.status === to ? [...c.items.filter((i) => i.id !== id), card] : c.items.filter((i) => i.id !== id),
  }));
}

type Vars = { id: string; from: string; to: string };

function setup() {
  const client = makeClient();
  client.setQueryData(qk.pipeline({}), board());
  client.setQueryData(qk.lead("L1"), { id: "L1", status: "new" });
  const wrapper = ({ children }: { children: ReactNode }) => <Providers client={client}>{children}</Providers>;
  const { result } = renderHook(
    () =>
      useOptimistic<Vars>({
        mutationFn: (v) => api.patch(`/api/leads/${v.id}/status`, { status: v.to }),
        patches: (v) => [
          { key: qk.pipeline({}), update: (old) => moveCard(old as Column[] | undefined, v.id, v.to) },
          { key: qk.lead(v.id), update: (old) => ({ ...(old as object), status: v.to }) },
        ],
        undo: (v) => ({ id: v.id, from: v.to, to: v.from }),
        successMessage: () => "Moved to Catching",
      }),
    { wrapper },
  );
  return { client, result };
}

afterEach(() => setUnauthorizedHandler(null));

describe("useOptimistic", () => {
  it("rolls back and calls onUnauthorized on 401", async () => {
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    server.use(
      http.patch(`${API}/leads/L1/status`, async () => {
        await gate;
        return HttpResponse.json({ error: { code: "not_authenticated", message: "Sign in.", field: null }, request_id: "r" }, { status: 401 });
      }),
    );
    const { client, result } = setup();
    const snapshot = structuredClone(client.getQueryData(qk.pipeline({})));

    act(() => result.current.mutate({ id: "L1", from: "new", to: "qualified" }));
    // optimistic: the card is in the new column while the request runs
    await waitFor(() =>
      expect((client.getQueryData(qk.pipeline({})) as Column[])[1].items.map((i) => i.id)).toEqual(["L1"]),
    );
    expect(client.getQueryData(qk.lead("L1"))).toEqual({ id: "L1", status: "qualified" });

    release();
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData(qk.pipeline({}))).toEqual(snapshot);
    expect(client.getQueryData(qk.lead("L1"))).toEqual({ id: "L1", status: "new" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("restores with Undo", async () => {
    const calls: string[] = [];
    server.use(
      http.patch(`${API}/leads/L1/status`, async ({ request }) => {
        const body = (await request.json()) as { status: string };
        calls.push(body.status);
        return HttpResponse.json({ id: "L1", status: body.status });
      }),
    );
    const { client, result } = setup();
    act(() => result.current.mutate({ id: "L1", from: "new", to: "qualified" }));
    await waitFor(() => expect(calls).toEqual(["qualified"]));
    expect((client.getQueryData(qk.pipeline({})) as Column[])[1].items).toHaveLength(1);

    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(calls).toEqual(["qualified", "new"]));
    expect((client.getQueryData(qk.pipeline({})) as Column[])[0].items.map((i) => i.id)).toEqual(["L1"]);
    expect(client.getQueryData(qk.lead("L1"))).toEqual({ id: "L1", status: "new" });
  });

  it("rolls back and offers Retry on a failed save", async () => {
    server.use(http.patch(`${API}/leads/L1/status`, () => HttpResponse.error()));
    const { client, result } = setup();
    act(() => result.current.mutate({ id: "L1", from: "new", to: "qualified" }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData(qk.pipeline({}))).toEqual(board());
    expect(await screen.findByText(/Couldn't save/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("removes a key that was not cached before the patch on a 409", async () => {
    server.use(
      http.patch(`${API}/leads/L2/status`, () =>
        HttpResponse.json({ error: { code: "conflict", message: "Changed.", field: null }, request_id: "r" }, { status: 409 }),
      ),
    );
    const client = makeClient();
    const wrapper = ({ children }: { children: ReactNode }) => <Providers client={client}>{children}</Providers>;
    const { result } = renderHook(
      () =>
        useOptimistic<Vars>({
          mutationFn: (v) => api.patch(`/api/leads/${v.id}/status`, { status: v.to }),
          patches: (v) => [{ key: qk.lead(v.id), update: (old) => ({ ...(old as object), status: v.to }) }],
        }),
      { wrapper },
    );
    act(() => result.current.mutate({ id: "L2", from: "new", to: "qualified" }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData(qk.lead("L2"))).toBeUndefined();
    expect(client.getQueryCache().find({ queryKey: qk.lead("L2"), exact: true })).toBeUndefined();
  });
});
