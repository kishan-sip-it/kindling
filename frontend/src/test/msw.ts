import { setupServer } from "msw/node";
import type { Me } from "../lib/types";

// One MSW server for every test. Tests add handlers with server.use(...);
// any request without a handler fails the test (onUnhandledRequest: "error").
export const server = setupServer();

// API calls in tests go to the jsdom origin, like same-origin calls in the app.
export const API = `${window.location.origin}/api`;

export function makeMe(overrides: Partial<Me> = {}): Me {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    full_name: "Asha Rao",
    email: "asha@example.com",
    role: "admin",
    timezone: "Asia/Kolkata",
    must_change_password: false,
    prefs: {},
    ...overrides,
    workspace: {
      id: "00000000-0000-4000-8000-000000000001",
      name: "Acme Solar",
      is_demo: false,
      expires_at: null,
      settings: { currency: "INR", stage_label_mode: "themed", stale_days: 7 },
      ...(overrides.workspace ?? {}),
    },
  };
}
