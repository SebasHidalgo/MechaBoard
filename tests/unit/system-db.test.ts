import { expectTypeOf, it } from "vitest";
import type { SystemDb } from "@/server/db/tenant";

// Checked by the type checker (pnpm typecheck): systemDb's type offers model queries only.
it("systemDb has no raw SQL, no transactions and no shop models on its type", () => {
  for (const check of [
    expectTypeOf<SystemDb>().not.toHaveProperty("$queryRaw"),
    expectTypeOf<SystemDb>().not.toHaveProperty("$executeRaw"),
    expectTypeOf<SystemDb>().not.toHaveProperty("$queryRawUnsafe"),
    expectTypeOf<SystemDb>().not.toHaveProperty("$executeRawUnsafe"),
    expectTypeOf<SystemDb>().not.toHaveProperty("$transaction"),
    expectTypeOf<SystemDb>().not.toHaveProperty("shop"),
    expectTypeOf<SystemDb>().not.toHaveProperty("membership"),
    expectTypeOf<SystemDb>().not.toHaveProperty("invitation"),
    expectTypeOf<SystemDb>().not.toHaveProperty("invitationEmail"),
    expectTypeOf<SystemDb>().not.toHaveProperty("membershipEvent"),
  ])
    void check;
  expectTypeOf<SystemDb>().toHaveProperty("pilotRequest");
  expectTypeOf<SystemDb>().toHaveProperty("profile");
});
