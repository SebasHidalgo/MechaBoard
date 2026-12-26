import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { ALONE } from "../db/support/alone";

// What every database on the test server shares: its roles, their memberships and passwords, and the list of databases.
const SHARED =
  /\b(?:CREATE|ALTER|DROP) (?:ROLE|DATABASE)\b|\bGRANT app_[\w, ]+ TO postgres_supabase\b|\bset(?:Local)?RuntimePassword\(/;

it("every database test that changes what the server's databases share runs alone", () => {
  const changing = readdirSync("tests/db")
    .filter((f) => f.endsWith(".test.ts"))
    .filter((f) => SHARED.test(readFileSync(`tests/db/${f}`, "utf8")));
  expect(changing.length).toBeGreaterThan(3);
  expect([...ALONE].sort()).toEqual(changing.sort());
});

it("the deploy that prepares a test database runs alone too, before it touches a role", () => {
  const steps = readFileSync("tools/db/test-db.mjs", "utf8");
  const turn = steps.indexOf("await serverTurn(ADMIN_URL, true)");
  expect(turn).toBeGreaterThan(0);
  expect(turn).toBeLessThan(steps.indexOf("supabase-roles.sql"));
});
