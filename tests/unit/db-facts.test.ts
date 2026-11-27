import { describe, expect, it } from "vitest";
import { dbFacts } from "@/server/db/errors";

// What the logs keep of a database error, from what Prisma with the pg adapter hands back.
const prismaError = (cause: Record<string, unknown>) => ({
  code: "P2010",
  meta: { driverAdapterError: { cause } },
});

describe("dbFacts", () => {
  it("names a check violation's table and constraint from Postgres's message", () => {
    expect(
      dbFacts(
        prismaError({
          originalCode: "23514",
          kind: "postgres",
          originalMessage:
            'new row for relation "people" violates check constraint "people_short"',
        }),
      ),
    ).toMatchObject({
      sqlState: "23514",
      table: "people",
      constraint: "people_short",
    });
  });

  it("keeps a foreign-key violation's table", () => {
    expect(
      dbFacts(
        prismaError({
          originalCode: "23503",
          kind: "ForeignKeyConstraintViolation",
          constraint: { index: "memberships_shop_id_fkey" },
          originalMessage:
            'insert or update on table "memberships" violates foreign key constraint "memberships_shop_id_fkey"',
        }),
      ),
    ).toMatchObject({
      table: "memberships",
      constraint: "memberships_shop_id_fkey",
    });
  });

  it("reads names from the message only for errors that name schema objects", () => {
    // An input error quoting what was sent: nothing taken from its text.
    const facts = dbFacts(
      prismaError({
        originalCode: "22P02",
        kind: "InvalidInputValue",
        originalMessage:
          'invalid input value for enum role: "x relation "ana@example.com" constraint "Ana""',
      }),
    );
    expect(facts).toMatchObject({ sqlState: "22P02" });
    expect(facts?.table).toBeUndefined();
    expect(facts?.constraint).toBeUndefined();
  });

  it("refuses a name that is not an identifier", () => {
    const facts = dbFacts(
      prismaError({
        originalCode: "23514",
        kind: "postgres",
        originalMessage:
          'new row for relation "Ana Pérez" violates check constraint "x y"',
      }),
    );
    expect(facts?.table).toBeUndefined();
    expect(facts?.constraint).toBeUndefined();
  });
});
