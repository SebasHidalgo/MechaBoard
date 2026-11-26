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

// The paged history: pages of 20, newest first, a cursor on the sequence column.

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

describe("the paged history", () => {
  it("gives the newest page first, 20 long, and says there is more", async () => {
    const page = await listMembershipEvents(asOwner, { take: 20 });
    expect(page.events).toHaveLength(20);
    expect(page.hasOlder).toBe(true);
    expect(page.hasNewer).toBe(false);
    const seqs = page.events.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => b - a));
    expect(page.events[0].action).toBe("invitation.created");
  });

  it("walks back page by page without a gap or a duplicate, and ends on the first record", async () => {
    const seen: number[] = [];
    let cursor: number | undefined;
    let pages = 0;
    for (;;) {
      const page = await listMembershipEvents(asOwner, {
        take: 20,
        before: cursor,
      });
      pages++;
      seen.push(...page.events.map((e) => e.seq));
      if (!page.hasOlder) break;
      cursor = page.events[page.events.length - 1].seq;
    }
    expect(pages).toBe(3);
    expect(seen).toHaveLength(TOTAL);
    expect(new Set(seen).size).toBe(TOTAL);
    expect(seen).toEqual([...seen].sort((a, b) => b - a));
    const last = await listMembershipEvents(asOwner, {
      take: 20,
      before: cursor,
    });
    expect(last.events).toHaveLength(TOTAL - 40);
    expect(last.events.at(-1)?.action).toBe("member.added");
  });

  it("walks forward again with the same records, newest first on each page", async () => {
    const older = await listMembershipEvents(asOwner, { take: 20 });
    const second = await listMembershipEvents(asOwner, {
      take: 20,
      before: older.events.at(-1)!.seq,
    });
    const back = await listMembershipEvents(asOwner, {
      take: 20,
      after: second.events[0].seq,
    });
    expect(back.events.map((e) => e.seq)).toEqual(
      older.events.map((e) => e.seq),
    );
    expect(back.hasNewer).toBe(false);
    expect(back.hasOlder).toBe(true);
    // From the middle, both directions exist.
    const middle = await listMembershipEvents(asOwner, {
      take: 20,
      after: second.events.at(-1)!.seq,
    });
    expect(middle.hasNewer).toBe(true);
  });

  it("is for owners only", async () => {
    await expect(listMembershipEvents(asAdmin, { take: 20 })).rejects.toThrow(
      ForbiddenError,
    );
  });
});
