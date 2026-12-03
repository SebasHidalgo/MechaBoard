import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { InviteLimitError, type ShopContext } from "@/server/db";
import { ensureProfile } from "@/server/modules/people/profile";
import { createShopWithOwner } from "@/server/modules/shops/create";
import {
  INVITATIONS_OPEN_PER_SHOP,
  INVITATIONS_PER_HOUR,
  inviteMember,
  revokeInvitation,
} from "@/server/modules/shops/members";
import { as, owner, runtime } from "./support/contexts";

// A shop's team links: so many open at once, so many new an hour, held by the server and the database.
const shops: string[] = [];
const people: string[] = [];
afterAll(async () => {
  await owner.query("DELETE FROM shops WHERE id = ANY($1)", [shops]);
  await owner.query("DELETE FROM profiles WHERE id = ANY($1)", [people]);
  await Promise.all([owner.end(), runtime.end()]);
});

async function shop() {
  const ownerId = randomUUID();
  people.push(ownerId);
  await ensureProfile(ownerId, "Ñ dueña límites");
  const s = await createShopWithOwner(ownerId, {
    name: "Taller Ñ Límites",
    canton: "103",
    phone: "2222-3333",
  });
  shops.push(s.id);
  const ctx: ShopContext = { profileId: ownerId, shopId: s.id, role: "owner" };
  return { id: s.id, ownerId, ctx };
}
// Links made earlier than this hour, as the owner's connection may date them.
const earlier = (s: { id: string; ownerId: string }, n: number) =>
  owner.query(
    `INSERT INTO invitations (shop_id, role, token_hash, invited_by, created_at, expires_at)
     SELECT $1, 'mechanic', md5(random()::text) || md5(random()::text), $2,
            now() - interval '2 hours', now() + interval '5 days'
     FROM generate_series(1, $3)`,
    [s.id, s.ownerId, n],
  );
// One link as a member writes it, skipping the server: its SQLSTATE when refused.
const link = (s: { id: string; ownerId: string }) =>
  as(
    "app_user",
    { person: s.ownerId, shop: s.id },
    "INSERT INTO invitations (shop_id, role, token_hash, invited_by) VALUES ($1, 'mechanic', $2, $3)",
    [s.id, randomUUID(), s.ownerId],
  );

describe("the database's limits on a shop's links", () => {
  it(`refuses one more than ${INVITATIONS_OPEN_PER_SHOP} open (MB022), and lets one in once another is revoked`, async () => {
    const s = await shop();
    await earlier(s, INVITATIONS_OPEN_PER_SHOP);
    expect(await link(s)).toBe("MB022");
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE id = (SELECT id FROM invitations WHERE shop_id = $1 LIMIT 1)",
      [s.id, s.ownerId],
    );
    expect(await link(s)).not.toBeTypeOf("string");
  });

  it(`refuses one more than ${INVITATIONS_PER_HOUR} new in an hour (MB023), revoked ones counted`, async () => {
    const s = await shop();
    for (let i = 0; i < INVITATIONS_PER_HOUR; i++)
      expect(await link(s)).not.toBeTypeOf("string");
    await owner.query(
      "UPDATE invitations SET revoked_at = now(), revoked_by = $2 WHERE shop_id = $1",
      [s.id, s.ownerId],
    );
    expect(await link(s)).toBe("MB023");
  });

  it("agrees with the server's numbers", async () => {
    const { rows } = await owner.query(
      "SELECT app.invitations_open_per_shop() AS open, app.invitations_per_hour() AS hour",
    );
    expect(rows[0]).toEqual({
      open: INVITATIONS_OPEN_PER_SHOP,
      hour: INVITATIONS_PER_HOUR,
    });
  });
});

describe("the server's count first", () => {
  it("refuses a link past the open limit, writing nothing", async () => {
    const s = await shop();
    await earlier(s, INVITATIONS_OPEN_PER_SHOP);
    await expect(inviteMember(s.ctx, "mechanic")).rejects.toMatchObject({
      name: "InviteLimitError",
      reason: "open",
    });
    const { rows } = await owner.query(
      "SELECT count(*)::int AS n FROM invitations WHERE shop_id = $1",
      [s.id],
    );
    expect(rows[0].n).toBe(INVITATIONS_OPEN_PER_SHOP);
  });

  it("refuses a link or an email past the hour's, revoked ones counted", async () => {
    const s = await shop();
    for (let i = 0; i < INVITATIONS_PER_HOUR; i++) {
      const made = await inviteMember(s.ctx, "mechanic");
      await revokeInvitation(s.ctx, made.id);
    }
    const tries = await Promise.all([
      inviteMember(s.ctx, "mechanic").catch((e: unknown) => e),
      inviteMember(s.ctx, "mechanic", `otra-${randomUUID()}@prueba.cr`).catch(
        (e: unknown) => e,
      ),
    ]);
    for (const e of tries) {
      expect(e).toBeInstanceOf(InviteLimitError);
      expect(e).toMatchObject({ reason: "hourly" });
    }
  });
});
