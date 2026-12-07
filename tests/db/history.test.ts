import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ShopContext } from "@/server/db";
import { ensureProfile } from "@/server/modules/people/profile";
import { shopWithOwner } from "../support/shops";
import { ForbiddenError } from "@/shared/permissions";
import {
  inviteMember,
  listMembershipEvents,
} from "@/server/modules/shops/members";
import { HISTORY_CAP } from "@/shared/history";

// Counted and paged through RLS; the global sequence behind the order stays on the server (#22).

const owner = new pg.Pool({ connectionString: process.env.DIRECT_URL });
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
  const s = await shopWithOwner(ownerId, {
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
  // Past the server's hourly limit: written as the owner's connection, each logged as the owner's.
  for (let i = 0; i < 45; i++)
    await owner.query(
      "INSERT INTO invitations (shop_id, role, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3)",
      [s.id, randomUUID(), ownerId],
    );
});

// The shop's records in the database's order, newest first: what the pages must add up to.
const order = async (shopId: string) =>
  (
    await owner.query(
      "SELECT id FROM membership_events WHERE shop_id = $1 ORDER BY seq DESC",
      [shopId],
    )
  ).rows.map((r) => r.id as string);

describe("the history's numbered pages", () => {
  // E4: the screen's default, 5.
  it("gives page 1 of 5 by default, with the shop's total and how many pages", async () => {
    const page = await listMembershipEvents(asOwner);
    expect(page).toMatchObject({
      page: 1,
      size: 5,
      total: TOTAL,
      pages: 10,
      first: 1,
      last: 5,
    });
    expect(page.events.map((e) => e.id)).toEqual(
      (await order(asOwner.shopId)).slice(0, 5),
    );
    expect(page.events[0].action).toBe("invitation.created");
  });

  it.each([5, 10, 15, 20])(
    "pages of %i add up to the whole history, in order, without a gap or a repeat",
    async (size) => {
      const first = await listMembershipEvents(asOwner, { size });
      const seen: string[] = [];
      for (let n = 1; n <= first.pages; n++)
        seen.push(
          ...(
            await listMembershipEvents(asOwner, { size, page: n })
          ).events.map((e) => e.id),
        );
      expect(first.pages).toBe(Math.ceil(TOTAL / size));
      expect(seen).toEqual(await order(asOwner.shopId));
    },
  );

  it("says which records a page shows: 6–10 of the total", async () => {
    const page = await listMembershipEvents(asOwner, { page: 2 });
    expect([page.first, page.last, page.total]).toEqual([6, 10, TOTAL]);
    const last = await listMembershipEvents(asOwner, { page: 10 });
    expect([last.first, last.last]).toEqual([46, TOTAL]);
    expect(last.events.at(-1)?.action).toBe("member.added");
  });

  it("a page past the end is the last one; one below 1 is the first", async () => {
    expect((await listMembershipEvents(asOwner, { page: 99 })).page).toBe(10);
    for (const page of [0, -3, Number.NaN])
      expect((await listMembershipEvents(asOwner, { page })).page).toBe(1);
  });

  // E3: «Todos» is one page with every record, up to the cap.
  it("«Todos» shows the whole history on one page, in order", async () => {
    const all = await listMembershipEvents(asOwner, { size: "todos", page: 3 });
    expect(all).toMatchObject({
      page: 1,
      pages: 1,
      total: TOTAL,
      first: 1,
      last: TOTAL,
      capped: false,
    });
    expect(all.events.map((e) => e.id)).toEqual(await order(asOwner.shopId));
  });

  it("«Todos» stops at the cap, the newest first, and says so", async () => {
    const id = randomUUID();
    profiles.push(id);
    await ensureProfile(id, "Ñ dueña muchos");
    const s = await shopWithOwner(id, {
      name: "Taller Ñ Muchos",
      canton: "103",
      phone: "2222-5555",
    });
    shops.push(s.id);
    await owner.query(
      `INSERT INTO membership_events (shop_id, actor_id, action, detail)
       SELECT $1, $2, 'shop.updated', 'phone' FROM generate_series(1, $3::int)`,
      [s.id, id, HISTORY_CAP],
    );
    const many = { profileId: id, shopId: s.id, role: "owner" } as const;
    const all = await listMembershipEvents(many, { size: "todos" });
    expect(all).toMatchObject({
      pages: 1,
      total: HISTORY_CAP + 1,
      first: 1,
      last: HISTORY_CAP,
      capped: true,
    });
    expect(all.events.map((e) => e.id)).toEqual(
      (await order(s.id)).slice(0, HISTORY_CAP),
    );
  });

  it("is for owners only", async () => {
    await expect(listMembershipEvents(asAdmin)).rejects.toThrow(ForbiddenError);
  });
});

describe("another shop's activity", () => {
  it("changes nothing in this shop's count or pages, and no page carries the sequence", async () => {
    const before = await Promise.all(
      [1, 2, 3].map((page) => listMembershipEvents(asOwner, { page })),
    );
    const otherId = randomUUID();
    profiles.push(otherId);
    await ensureProfile(otherId, "Ñ dueño de al lado");
    const s = await shopWithOwner(otherId, {
      name: "Taller Ñ Vecino",
      canton: "103",
      phone: "2222-4444",
    });
    shops.push(s.id);
    const other = { profileId: otherId, shopId: s.id, role: "owner" } as const;
    for (let i = 0; i < 12; i++) await inviteMember(other, "mechanic");
    const after = await Promise.all(
      [1, 2, 3].map((page) => listMembershipEvents(asOwner, { page })),
    );
    expect(after).toEqual(before);
    for (const page of after)
      for (const e of page.events) expect(e).not.toHaveProperty("seq");
    // And next door sees its own 13 records only.
    expect((await listMembershipEvents(other)).total).toBe(13);
  });
});
