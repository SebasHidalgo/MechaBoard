import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { parseEnv, testSchema } from "./src/lib/env.mjs";

// Database tests: only against the local test database (pnpm db:test sets it up); the schema
// refuses any other host.
const env = parseEnv(testSchema, "tests", [], {
  TEST_DATABASE_URL:
    "postgresql://postgres_supabase:postgres@127.0.0.1:54329/mechaboard_test",
  ...process.env,
});
const url = env.TEST_DATABASE_URL;

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Tests run server code outside React's server layer.
      "server-only": fileURLToPath(
        new URL("./node_modules/server-only/empty.js", import.meta.url),
      ),
    },
  },
  test: {
    include: ["tests/db/**/*.test.ts"],
    environment: "node",
    // One database: files run one after another.
    fileParallelism: false,
    env: { DATABASE_URL: url, DIRECT_URL: url, CI: env.CI ?? "" },
    testTimeout: 30_000,
  },
});
