import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { parseEnv, testSchema } from "./src/lib/env.mjs";

parseEnv(testSchema, "tests");

const port = Number(process.env.PORT ?? 3100);
const baseURL = `http://localhost:${port}`;
// CI also starts the build without the dev-route flag, to prove the 404.
const offPort = port + 1;
if (process.env.CI) process.env.DEV_OFF_URL = `http://localhost:${offPort}`;
// PILOT_FAKE: the pilot form's database and Resend are replaced at the server boundary;
// the fakes log each save, email and drop to PILOT_FAKE_LOG, which workers inherit.
process.env.PILOT_FAKE_LOG ??= join(
  tmpdir(),
  `mechaboard-pilot-fake-${Date.now()}.jsonl`,
);
const testEnv = {
  // PostHog runs as in production, its relay answering locally (src/app/senal).
  NEXT_PUBLIC_ANALYTICS_TEST: "1",
  NEXT_PUBLIC_POSTHOG_KEY: "phc_e2e-placeholder",
  PILOT_FAKE: "1",
  PILOT_FAKE_LOG: process.env.PILOT_FAKE_LOG,
  // These pages read no database and no session: the local stack's addresses (CI's too), so the
  // server never takes a hosted one from .env.local.
  DATABASE_URL: "postgresql://mechaboard_runtime@127.0.0.1:1/placeholder",
  DIRECT_URL: "postgresql://placeholder@127.0.0.1:1/placeholder",
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:25321",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_e2e-placeholder",
};
// CI: main's runs after a merge get the fast set; pull requests, manual runs and local runs, everything.
const full = !process.env.CI || process.env.E2E_FULL === "1";
const HEAVY = /visual\.spec/;
// Tests tagged @copy check wording only: Chromium runs them, WebKit skips them (docs/deploy.md §5.10).
const COPY = /@copy/;

export default defineConfig({
  testDir: "./tests/e2e",
  // Its own folder: pnpm auth:e2e writes to test-results/auth-e2e, so neither run clears the other.
  outputDir: "test-results/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // CI also lists each test as it ends: a run cut off by its time limit still shows where it was.
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL,
    trace: "retain-on-failure",
    // Use the real GPU locally; CI falls back to software WebGL.
    launchOptions: process.env.CI
      ? {}
      : { args: ["--use-angle=gl", "--enable-gpu"] },
  },
  projects: [
    {
      name: "desktop-chromium",
      testIgnore: full ? [] : HEAVY,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "mobile-chromium",
      testIgnore: full ? [] : HEAVY,
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
    // The confirmation dialog's centring and Escape, the one select and the date and time pickers, on desktop WebKit (Safari).
    ...(full
      ? [
          {
            name: "desktop-webkit",
            testMatch: /(confirm-dialog|select|pickers)\.spec/,
            grepInvert: COPY,
            use: {
              ...devices["Desktop Safari"],
              viewport: { width: 1440, height: 900 },
              launchOptions: {},
            },
          },
        ]
      : []),
    // The hero, the form and in-page links on the iOS engine.
    ...(full
      ? [
          {
            name: "iphone-webkit",
            // One page at a time: under parallel load WebKit's renderer failed to allocate a 3x
            // screen bitmap (Skia fatal error) and crashed, closing the page mid-test.
            workers: 1,
            testMatch: /(hero|pilot-form|anchors)\.spec/,
            grepInvert: COPY,
            use: { ...devices["iPhone 15"], launchOptions: {} },
          },
        ]
      : []),
  ],
  webServer: [
    {
      command: process.env.CI
        ? `pnpm start --port ${port}`
        : `pnpm dev --port ${port}`,
      url: baseURL,
      env: { ...testEnv, ENABLE_DEV_ROUTES: "1" },
      // Never reuse: a server started without PILOT_FAKE would write real rows.
      reuseExistingServer: false,
      timeout: 120_000,
    },
    ...(process.env.CI
      ? [
          {
            command: `pnpm start --port ${offPort}`,
            url: `http://localhost:${offPort}`,
            env: { ...testEnv, ENABLE_DEV_ROUTES: "0" },
            reuseExistingServer: false,
            timeout: 120_000,
          },
        ]
      : []),
  ],
});
