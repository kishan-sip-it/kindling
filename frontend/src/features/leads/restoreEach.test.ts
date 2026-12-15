import { http, HttpResponse, delay } from "msw";
import { describe, expect, it } from "vitest";
import { API, server } from "../../test/msw";
import { restoreEach } from "./leadMutations";

describe("restoreEach (Undo of a bulk archive)", () => {
  it("restores every lead with at most 6 requests in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    const seen: string[] = [];
    server.use(
      http.post(`${API}/leads/:id/restore`, async ({ params }) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await delay(5);
        inFlight -= 1;
        seen.push(params.id as string);
        return HttpResponse.json({});
      }),
    );
    const ids = Array.from({ length: 20 }, (_, i) => `id-${i}`);
    await restoreEach(ids);
    expect([...seen].sort()).toEqual([...ids].sort());
    expect(peak).toBe(6);
  });

  it("still tries every lead when one fails, then throws", async () => {
    const seen: string[] = [];
    server.use(
      http.post(`${API}/leads/:id/restore`, ({ params }) => {
        seen.push(params.id as string);
        return params.id === "id-1"
          ? HttpResponse.json({ error: { code: "not_found", message: "Lead not found." } }, { status: 404 })
          : HttpResponse.json({});
      }),
    );
    const ids = Array.from({ length: 10 }, (_, i) => `id-${i}`);
    await expect(restoreEach(ids)).rejects.toMatchObject({ status: 404 });
    expect(seen).toHaveLength(10);
  });
});
