import { API_PORT, WEB_PORT, PORT_MIN, PORT_MAX, e2ePort } from "../../e2e/ports";

describe("E2E server ports", () => {
  it("default inside the allowed 5299-5310 range and differ", () => {
    for (const p of [API_PORT, WEB_PORT]) {
      expect(p).toBeGreaterThanOrEqual(PORT_MIN);
      expect(p).toBeLessThanOrEqual(PORT_MAX);
    }
    expect(API_PORT).not.toBe(WEB_PORT);
  });

  it("reads an override and rejects ports outside the range", () => {
    expect(e2ePort("5305", 5308)).toBe(5305);
    expect(e2ePort(undefined, 5308)).toBe(5308);
    expect(() => e2ePort("58001", 5308)).toThrow();
    expect(() => e2ePort("abc", 5308)).toThrow();
  });
});
