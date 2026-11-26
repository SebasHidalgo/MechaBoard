import { expectTypeOf, it } from "vitest";
import type { LockedDb } from "@/server/db/tenant";

// Checked by the type checker (pnpm typecheck): the client under withAdvisoryLock offers model queries only.
it("the client under the advisory lock has no raw SQL, no transactions and no shop models on its type", () => {
  for (const check of [
    expectTypeOf<LockedDb>().not.toHaveProperty("$queryRaw"),
    expectTypeOf<LockedDb>().not.toHaveProperty("$executeRaw"),
    expectTypeOf<LockedDb>().not.toHaveProperty("$queryRawUnsafe"),
    expectTypeOf<LockedDb>().not.toHaveProperty("$executeRawUnsafe"),
    expectTypeOf<LockedDb>().not.toHaveProperty("$transaction"),
    expectTypeOf<LockedDb>().not.toHaveProperty("shop"),
    expectTypeOf<LockedDb>().not.toHaveProperty("membership"),
    expectTypeOf<LockedDb>().not.toHaveProperty("invitation"),
    expectTypeOf<LockedDb>().not.toHaveProperty("invitationEmail"),
    expectTypeOf<LockedDb>().not.toHaveProperty("membershipEvent"),
  ])
    void check;
  expectTypeOf<LockedDb>().toHaveProperty("pilotRequest");
  expectTypeOf<LockedDb>().toHaveProperty("profile");
});
