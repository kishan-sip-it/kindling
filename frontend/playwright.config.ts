// E2E (spec §10): uvicorn on 127.0.0.1:5308 + vite preview on 127.0.0.1:5307
// (override with E2E_API_PORT / E2E_WEB_PORT; must stay in 5299-5310)
// against the kindling_e2e_test database. reuseExistingServer is false, so a
// foreign server on a busy port fails the run instead of answering the tests.
import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BACKEND_DIR as backend, PYTHON } from "./e2e/python";
import { API_PORT, WEB_PORT } from "./e2e/ports";

const here = path.dirname(fileURLToPath(import.meta.url));
const desktopChrome = devices["Desktop Chrome"];

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "mobile-390", use: { ...desktopChrome, viewport: { width: 390, height: 844 }, hasTouch: true } },
    { name: "desktop-1366", use: { ...desktopChrome, viewport: { width: 1366, height: 768 } } },
    { name: "wide-1920", use: { ...desktopChrome, viewport: { width: 1920, height: 1080 } } },
    // Only the layout sweep: the K14 review found sideways scroll at 768–820.
    { name: "tablet-768", testMatch: /layout\.spec\.ts/, use: { ...desktopChrome, viewport: { width: 768, height: 1024 } } },
  ],
  webServer: [
    {
      command: `${PYTHON} -m uvicorn app.main:app --host 127.0.0.1 --port ${API_PORT}`,
      cwd: backend,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        APP_ENV: "test",
        RATE_LIMIT_SCALE: "100",
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        JWT_SECRET_KEY: process.env.E2E_JWT_SECRET_KEY ?? "e2e-only-jwt-secret-0123456789abcdefghijklmn",
      },
    },
    {
      command: `npx vite build && npx vite preview --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      cwd: here,
      url: `http://127.0.0.1:${WEB_PORT}/`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { KINDLING_API_ORIGIN: `http://127.0.0.1:${API_PORT}` },
    },
  ],
});
