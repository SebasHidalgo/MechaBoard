import { networkInterfaces } from "node:os";
import { defineConfig, devices } from "@playwright/test";
import { parseEnv, testSchema } from "./src/lib/env.mjs";
import { stackEnv } from "./tools/auth/stack-env.mjs";

parseEnv(testSchema, "tests");

// Sign-in against a local Supabase stack (pnpm auth:e2e), never the hosted project. Like a phone on
// the shop's Wi-Fi: a production build reached through this machine's network address (plain http,
// not localhost, where browsers relax cookie rules), on mobile Chromium and mobile WebKit.
const port = 3200;
const lan =
  Object.values(networkInterfaces())
    .flat()
    .find((i) => i?.family === "IPv4" && !i.internal)?.address ?? "127.0.0.1";
const stack = stackEnv();
process.env.MAILPIT_URL = stack.MAILPIT_URL;
// The specs reach the stack's database directly to arrange sample shops.
process.env.DATABASE_URL = stack.DATABASE_URL;
const phone = { width: 390, height: 844 };

export default defineConfig({
  testDir: "./tests/auth-e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://${lan}:${port}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "phone-chromium",
      use: { ...devices["Pixel 7"], viewport: phone },
    },
    {
      name: "phone-webkit",
      use: { ...devices["iPhone 15"], viewport: phone },
    },
  ],
  webServer: {
    // The check refuses to start the app unless every value points to the local stack.
    command: `node tools/auth/check-stack-env.mjs && pnpm build && pnpm start --port ${port} --hostname 0.0.0.0`,
    url: `http://127.0.0.1:${port}/entrar`,
    env: {
      // Its own build folder: the build pnpm start serves is never replaced.
      NEXT_DIST_DIR: ".next-auth-e2e",
      NEXT_PUBLIC_SUPABASE_URL: stack.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      DATABASE_URL: stack.DATABASE_URL,
      DIRECT_URL: stack.DIRECT_URL,
    },
    // The server's step lines (shop_choice.*, shop_context.*) show in the run and in CI logs.
    stdout: "pipe",
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
