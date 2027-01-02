import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { parseEnv, testSchema } from "./src/lib/env.mjs";
import { APP_URL } from "./tests/support/app-url";
import { stackEnv } from "./tools/auth/stack-env.mjs";

parseEnv(testSchema, "tests");

// Sign-in against a local Supabase stack (pnpm auth:e2e), never the hosted project. A production
// build that listens on 127.0.0.1 only. Chromium plays another device on the shop's Wi-Fi: it
// reaches the app as mechaboard.lan, and localhost and 127.0.0.1 do not exist for it, so any URL built
// from this server's idea of its own address fails, as on a phone. WebKit has no such switch and
// uses 127.0.0.1.
const port = 3200;
const server = `http://127.0.0.1:${port}`;
const stack = stackEnv();
process.env.MAILPIT_URL = stack.MAILPIT_URL;
// The specs reach the stack's database directly, as its owner, to arrange sample shops; the app logs
// in as the runtime role.
process.env.DIRECT_URL = stack.DIRECT_URL;
// And as the runtime role, for the daily job's step (tests/auth-e2e/account-cleanup.spec.ts).
process.env.DATABASE_URL = stack.DATABASE_URL;
// Auth itself, for the direct call its hook refuses (tests/auth-e2e/signup-hook.spec.ts).
process.env.NEXT_PUBLIC_SUPABASE_URL = stack.NEXT_PUBLIC_SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY =
  stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
// Invitation emails are faked at the server boundary and logged here for the specs to read.
process.env.PILOT_FAKE_LOG ??= join(
  tmpdir(),
  `mechaboard-auth-fake-${Date.now()}.jsonl`,
);
// CI serves the build its own job made (docs/deploy.md §5.10).
const build = process.env.CI ? "node tools/ci/built.mjs check" : "pnpm build";
const phone = { width: 390, height: 844 };
// Tests tagged @copy check wording only: Chromium runs them, WebKit skips them (docs/deploy.md §5.10).
const COPY = /@copy/;

// The team page's dialogs, the history's pages and live updates on a wide screen, on both engines.
const wide = (device: "Desktop Chrome" | "Desktop Safari") => ({
  testMatch: /(zz-diag|team-dialog|history|live|selects)\.spec/,
  use: {
    ...devices[device],
    viewport: { width: 1440, height: 900 },
    baseURL: server,
  },
});

export default defineConfig({
  testDir: "./tests/auth-e2e",
  outputDir: "test-results/auth-e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // Two minutes for any test, the slowest in CI taking one: a hung test fails on its own, with its trace, well before its shard's 20 (docs/deploy.md §5.10).
  timeout: 120_000,
  // CI also lists each test as it ends: a run cut off by its time limit still shows where it was.
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  // Screenshots are how a CI failure gets read; locally the screencast pegs WebKit's UI process on
  // Windows and every step crawls.
  use: {
    trace: { mode: "retain-on-failure", screenshots: !!process.env.CI },
  },
  projects: [
    { name: "desktop-chromium", ...wide("Desktop Chrome") },
    // A person's own actions, what a live signal fetches, the photos, the customer's link and its «Acepto», at phone size, on Chromium too (F2-F5, F2-I, F2-J, F2-J3).
    {
      name: "phone-chromium",
      testMatch:
        /(live-(actions|fetches|forms)|photos|customer-link|link-acceptance|link-code|erase|due-customers|customer-notice)\.spec/,
      use: { ...devices["Pixel 7"], viewport: phone, baseURL: server },
    },
    {
      name: "phone-webkit",
      testIgnore: /(team-dialog|live)\.spec/,
      grepInvert: COPY,
      use: { ...devices["iPhone 15"], viewport: phone, baseURL: server },
    },
    {
      name: "other-device",
      // Live updates and photos need the stack's Realtime and Storage, at 127.0.0.1, which this device cannot reach: the desktops and the phones run them.
      testIgnore:
        /(team-dialog|live|live-actions|live-fetches|live-forms|photos|customer-link|link-acceptance|link-code|erase|due-customers|customer-notice)\.spec/,
      use: {
        ...devices["Pixel 7"],
        viewport: phone,
        baseURL: `http://mechaboard.lan:${port}`,
        launchOptions: {
          args: [
            "--host-resolver-rules=MAP mechaboard.lan 127.0.0.1, MAP localhost ~NOTFOUND, MAP 127.0.0.1 ~NOTFOUND",
          ],
        },
      },
    },
    { name: "desktop-webkit", grepInvert: COPY, ...wide("Desktop Safari") },
  ],
  webServer: {
    // The check refuses to start the app unless every value points to the local stack; CI's own build, unless it holds the same ones.
    command: `node tools/auth/check-stack-env.mjs && ${build} && pnpm start --port ${port} --hostname 127.0.0.1`,
    url: `${server}/entrar`,
    env: {
      // Here, a build folder of its own: the build pnpm start serves is never replaced.
      NEXT_DIST_DIR: process.env.CI ? ".next" : ".next-auth-e2e",
      PILOT_FAKE: "1",
      PILOT_FAKE_LOG: process.env.PILOT_FAKE_LOG,
      APP_URL,
      NEXT_PUBLIC_SUPABASE_URL: stack.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      DATABASE_URL: stack.DATABASE_URL,
      DIRECT_URL: stack.DIRECT_URL,
      // The link's codes land in the stack's Mailpit, where the specs read them.
      MAILPIT_URL: stack.MAILPIT_URL,
      SUPABASE_SECRET_KEY: stack.SUPABASE_SECRET_KEY,
      // PostHog as in production, for the signed-in page views; its relay sends nothing out.
      NEXT_PUBLIC_ANALYTICS_TEST: "1",
      NEXT_PUBLIC_POSTHOG_KEY: "phc_e2e-placeholder",
    },
    // The server's step lines (request.post, shop_choice.*, shop_context.*) show in the run and CI.
    stdout: "pipe",
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
