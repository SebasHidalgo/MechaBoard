import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import { parseEnv, testSchema } from "./src/lib/env.mjs";
import { localRuntimeUrl } from "./tools/db/runtime-role.mjs";

// Database tests: only against the local test database (pnpm db:test sets it up); the schema
// refuses any other host. The app's code logs in as the runtime role (DATABASE_URL), as it does
// deployed; the tests' own setup uses the owner (DIRECT_URL).
const env = parseEnv(testSchema, "tests", [], {
  TEST_DATABASE_URL:
    "postgresql://postgres_supabase:postgres@127.0.0.1:25339/mechaboard_test",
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
    setupFiles: [
      "tests/db/support/server-turn.ts",
      "tests/db/support/one-day.ts",
    ],
    // One database: files run one after another.
    fileParallelism: false,
    env: {
      DATABASE_URL: localRuntimeUrl(url),
      DIRECT_URL: url,
      CI: env.CI ?? "",
    },
    testTimeout: 30_000,
  },
});
