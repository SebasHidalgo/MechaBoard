import { PrismaPg } from "@prisma/adapter-pg";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";
import { logUnexpected } from "@/server/log";

// A database error in the logs: its SQLSTATE, constraint and table, never its message or detail.
// Postgres puts the failing row in the detail, names included, and no scrubber knows a name.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
afterAll(() => prisma.$disconnect());
afterEach(() => vi.restoreAllMocks());

const NAME = "Begoña Quirós";

it("a check violation on a row with a name logs its code, constraint and table, not the row", async () => {
  const e = await prisma
    .$transaction(async (tx) => {
      await tx.$executeRawUnsafe(
        "CREATE TEMP TABLE people_probe (name text CONSTRAINT people_probe_short CHECK (length(name) < 5)) ON COMMIT DROP",
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO people_probe (name) VALUES ('${NAME}')`,
      );
    })
    .catch((x: unknown) => x);
  const lines: string[] = [];
  vi.spyOn(console, "error").mockImplementation((t: unknown) => {
    lines.push(String(t));
  });
  const id = logUnexpected("action.failed", e, { kind: "shop" });
  expect(lines).toHaveLength(1);
  const line = JSON.parse(lines[0]) as Record<string, unknown>;
  expect(line).toMatchObject({
    event: "action.failed",
    errorId: id,
    sqlState: "23514",
    constraint: "people_probe_short",
    table: "people_probe",
  });
  for (const leak of [NAME, "Begoña", "Failing row", "violates"])
    expect(lines[0]).not.toContain(leak);
});

it("a foreign-key violation keeps its table", async () => {
  const e = await prisma
    .$executeRawUnsafe(
      "INSERT INTO memberships (shop_id, profile_id, role, updated_at) VALUES (gen_random_uuid(), gen_random_uuid(), 'mechanic', now())",
    )
    .catch((x: unknown) => x);
  const lines: string[] = [];
  vi.spyOn(console, "error").mockImplementation((t: unknown) => {
    lines.push(String(t));
  });
  logUnexpected("action.failed", e, { kind: "shop" });
  expect(JSON.parse(lines[0])).toMatchObject({
    sqlState: "23503",
    table: "memberships",
    constraint: expect.stringMatching(/^memberships_\w+_fkey$/),
  });
});
