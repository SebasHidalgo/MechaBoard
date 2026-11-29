import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import pg from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PrismaClient } from "@/generated/prisma/client";

// The history's count and its page come from one read: a change that lands between the count and
// the rows never makes them disagree ("Mostrando 11–12 de 11"). The app's client is this file's,
// so a change can be committed right after the count, on another connection.
let between: (() => Promise<unknown>) | undefined;
(globalThis as { prisma?: unknown }).prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
}).$extends({
  query: {
    membershipEvent: {
      async count({ args, query }) {
        const n = await query(args);
        const change = between;
        between = undefined;
        await change?.();
        return n;
      },
    },
  },
});
const { ensureProfile } = await import("@/server/modules/people/profile");
const { createShopWithOwner } = await import("@/server/modules/shops/create");
const { inviteMember, listMembershipEvents } =
  await import("@/server/modules/shops/members");

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
const profiles: string[] = [];
let shopId = "";
let asOwner: { profileId: string; shopId: string; role: "owner" };
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = $1", [shopId]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

// 1 record for the shop's creation and 10 invitations: 11, so page 2 of 10 holds one.
beforeAll(async () => {
  const id = randomUUID();
  profiles.push(id);
  await ensureProfile(id, "Ñ dueña instantánea");
  shopId = (
    await createShopWithOwner(id, {
      name: "Taller Ñ Instantánea",
      canton: "103",
      phone: "2222-3333",
    })
  ).id;
  asOwner = { profileId: id, shopId, role: "owner" };
  for (let i = 0; i < 10; i++) await inviteMember(asOwner, "mechanic");
});

it("counts and pages from one snapshot, whatever lands between them", async () => {
  // Another member renames the shop right after the count: the trail gets a 12th record.
  between = () =>
    owner.query("UPDATE shops SET name = $2 WHERE id = $1", [
      shopId,
      "Taller Ñ Instantánea 2",
    ]);
  const page = await listMembershipEvents(asOwner, { page: 2, size: 10 });
  expect(between).toBeUndefined();
  expect(page).toMatchObject({ total: 11, pages: 2, first: 11, last: 11 });
  expect(page.events).toHaveLength(1);
  // The change did land: the next read shows it.
  expect(await listMembershipEvents(asOwner, { page: 2 })).toMatchObject({
    total: 12,
    last: 12,
  });
});
