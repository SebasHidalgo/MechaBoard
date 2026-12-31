import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// The e2e specs share one database and run side by side: a table's guard rests only inside one transaction (tests/support/past-guard.ts), never for everyone.
const HELPER = join("tests", "support", "past-guard.ts");

it("no spec turns off a table's triggers by itself", () => {
  const files = ["tests/auth-e2e", "tests/e2e", "tests/support"].flatMap(
    (dir) =>
      readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => f.endsWith(".ts"))
        .map((f) => join(dir, f)),
  );
  expect(files).toContain(HELPER);
  expect(
    files.filter(
      (f) =>
        f !== HELPER &&
        /(DISABLE|ENABLE)\s+TRIGGER|session_replication_role/i.test(
          readFileSync(f, "utf8"),
        ),
    ),
  ).toEqual([]);
});
