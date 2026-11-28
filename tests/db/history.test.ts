import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ShopContext } from "@/server/db";
import { ensureProfile } from "@/server/modules/people/profile";
import { createShopWithOwner } from "@/server/modules/shops/create";
import { ForbiddenError } from "@/shared/permissions";
import {
  inviteMember,
  listMembershipEvents,
} from "@/server/modules/shops/members";

// The paged history: pages of 20, newest first. Its cursor is a record's own id, which the server
// places in the shop's order; the global sequence behind that order never leaves the server.

const owner = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const shops: string[] = [];
const profiles: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [profiles]);
  await owner.end();
});

let asOwner: ShopContext;
let asAdmin: ShopContext;
// 1 record for the shop's creation, 1 for the admin, then 45 invitations: 47 in all.
const TOTAL = 47;

beforeAll(async () => {
  const ownerId = randomUUID();
  const adminId = randomUUID();
  profiles.push(ownerId, adminId);
  await ensureProfile(ownerId, "Ñ dueña historial");
  await ensureProfile(adminId, "Ñ admin historial");
  const s = await createShopWithOwner(ownerId, {
    name: "Taller Ñ Historial",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  await owner.query(
    "INSERT INTO memberships (shop_id, profile_id, role) VALUES ($1, $2, 'admin')",
    [s.id, adminId],
  );
  asOwner = { profileId: ownerId, shopId: s.id, role: "owner" };
  asAdmin = { profileId: adminId, shopId: s.id, role: "admin" };
  for (let i = 0; i < 45; i++) await inviteMember(asOwner, "mechanic");
});

// The shop's records in the database's order, newest first: what the pages must add up to.
const order = async (shopId: string) =>
  (
    await owner.query(
      "SELECT id FROM membership_events WHERE shop_id = $1 ORDER BY seq DESC",
      [shopId],
    )
  ).rows.map((r) => r.id as string);
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("the paged history", () => {
  it("gives the newest page first, 20 long, and says there is more", async () => {
    const page = await listMembershipEvents(asOwner, { take: 20 });
    expect(page.events).toHaveLength(20);
    expect(page.hasOlder).toBe(true);
    expect(page.hasNewer).toBe(false);
    expect(page.events.map((e) => e.id)).toEqual(
      (await order(asOwner.shopId)).slice(0, 20),
    );
    expect(page.events[0].action).toBe("invitation.created");
  });

  it("walks back page by page without a gap or a duplicate, and ends on the first record", async () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    for (;;) {
      const page = await listMembershipEvents(asOwner, {
        take: 20,
        before: cursor,
      });
      pages++;
      seen.push(...page.events.map((e) => e.id));
      if (!page.hasOlder) break;
      cursor = page.older!;
    }
    expect(pages).toBe(3);
    expect(seen).toEqual(await order(asOwner.shopId));
    expect(seen).toHaveLength(TOTAL);
    const last = await listMembershipEvents(asOwner, {
      take: 20,
      before: cursor,
    });
    expect(last.events).toHaveLength(TOTAL - 40);
    expect(last.events.at(-1)?.action).toBe("member.added");
  });

  it("walks forward again with the same records, newest first on each page", async () => {
    const newest = await listMembershipEvents(asOwner, { take: 20 });
    const second = await listMembershipEvents(asOwner, {
      take: 20,
      before: newest.older!,
    });
    const back = await listMembershipEvents(asOwner, {
      take: 20,
      after: second.newer!,
    });
    expect(back.events.map((e) => e.id)).toEqual(
      newest.events.map((e) => e.id),
    );
    expect(back.hasNewer).toBe(false);
    expect(back.hasOlder).toBe(true);
    // From the middle, both directions exist.
    const middle = await listMembershipEvents(asOwner, {
      take: 20,
      after: second.events.at(-1)!.id,
    });
    expect(middle.hasNewer).toBe(true);
  });

  it("is for owners only", async () => {
    await expect(listMembershipEvents(asAdmin, { take: 20 })).rejects.toThrow(
      ForbiddenError,
    );
  });
});

// The old cursor was the global sequence: the gap between two of a shop's cursors counted every
// other shop's records in between (#22).
describe("two shops' cursors", () => {
  let other: ShopContext;
  let records: string[];
  beforeAll(async () => {
    const otherId = randomUUID();
    profiles.push(otherId);
    await ensureProfile(otherId, "Ñ dueño de al lado");
    const s = await createShopWithOwner(otherId, {
      name: "Taller Ñ Vecino",
      canton: "103",
      phone: "2222-4444",
    });
    shops.push(s.id);
    other = { profileId: otherId, shopId: s.id, role: "owner" };
    // One record here, a busy hour next door, one more record here.
    await inviteMember(asOwner, "mechanic");
    for (let i = 0; i < 7; i++) await inviteMember(other, "mechanic");
    await inviteMember(asOwner, "mechanic");
    records = (await order(asOwner.shopId)).slice(0, 2);
  });

  it("are the records' own random ids, and the pages carry no sequence", async () => {
    const first = await listMembershipEvents(asOwner, { take: 1 });
    const second = await listMembershipEvents(asOwner, {
      take: 1,
      before: first.older!,
    });
    expect([first.older, second.newer]).toEqual(records);
    for (const cursor of [first.older, second.newer, second.older])
      expect(cursor).toMatch(UUID);
    for (const page of [first, second])
      for (const e of page.events) expect(e).not.toHaveProperty("seq");
    // Next door's 7 records in between change nothing: the two pages are adjacent.
    expect(second.events.map((e) => e.id)).toEqual([records[1]]);
  });

  it("mean nothing in another shop: there, one is no cursor at all", async () => {
    const mine = await listMembershipEvents(asOwner, { take: 1 });
    const there = await listMembershipEvents(other, {
      take: 3,
      before: mine.older!,
    });
    const fresh = await listMembershipEvents(other, { take: 3 });
    expect(there).toEqual(fresh);
  });

  it("anything else in the address is no cursor either", async () => {
    const fresh = await listMembershipEvents(asOwner, { take: 3 });
    for (const before of ["12", "x", randomUUID()])
      expect(await listMembershipEvents(asOwner, { take: 3, before })).toEqual(
        fresh,
      );
  });
});
