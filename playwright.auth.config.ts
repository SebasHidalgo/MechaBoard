import { defineConfig, devices } from "@playwright/test";
import { stackEnv } from "./tools/auth/stack-env.mjs";

// The email-code flow against a local Supabase stack (pnpm auth:e2e). Never the hosted project.
const port = 3200;
const stack = stackEnv();
process.env.MAILPIT_URL = stack.MAILPIT_URL;

export default defineConfig({
  testDir: "./tests/auth-e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    ...devices["Pixel 7"],
    viewport: { width: 390, height: 844 },
  },
  webServer: {
    command: `pnpm dev --port ${port} --hostname 127.0.0.1`,
    url: `http://127.0.0.1:${port}/entrar`,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: stack.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      DATABASE_URL: stack.DATABASE_URL,
      DIRECT_URL: stack.DIRECT_URL,
    },
    reuseExistingServer: false,
    timeout: 180_000,
  },
});
