import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Database tests: only against the local test database (pnpm db:test sets it up).
const url =
  process.env.TEST_DATABASE_URL ??
  "postgresql://postgres_supabase:postgres@127.0.0.1:54329/llave_test";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname))
  throw new Error("Database tests run only against a local Postgres.");

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/db/**/*.test.ts"],
    environment: "node",
    // One database: files run one after another.
    fileParallelism: false,
    env: { DATABASE_URL: url, DIRECT_URL: url, CI: process.env.CI ?? "" },
    testTimeout: 30_000,
  },
});
