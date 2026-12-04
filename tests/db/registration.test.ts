import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { InvitationError, ShopInvitationError } from "@/server/db";
import {
  acceptPendingInvitation,
  openShop,
  pendingInvitation,
  shopOffer,
} from "@/server/modules/registration/invitation";
import { shopWithOwner } from "../support/shops";
import {
  account,
  admin,
  cleanUp,
  owner,
  shopInvitation,
} from "./support/contexts";

// The registration pages' reads and writes, through the module (src/server/modules/registration).
afterAll(cleanUp);

const mail = () => `registro-${randomUUID()}@prueba.cr`;
const shop = { name: "Taller Ñandú", canton: "103", phone: "2222-3333" };

describe("what a shop invitation's link offers", () => {
  it("signed out: the shop, the person's name and the address, never whose it is", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    expect(await shopOffer(null, inv.token)).toEqual({
      ok: true,
      email: to,
      kind: "new_person",
      personName: "Marta Ñúñez",
      shopName: "Taller Ñandú",
      expiresAt: expect.any(Date),
      mine: false,
    });
  });

  it("signed in: mine only for the verified address the invitation names", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    const her = await account(to.toUpperCase());
    const other = await account(mail());
    const unverified = await account(to, { verified: false });
    expect(await shopOffer(her, inv.token)).toMatchObject({ mine: true });
    expect(await shopOffer(other, inv.token)).toMatchObject({ mine: false });
    expect(await shopOffer(unverified, inv.token)).toMatchObject({
      mine: false,
    });
  });

  it("names why a link offers nothing, and a malformed one is simply not found", async () => {
    const me = await admin();
    const usedFor = mail();
    const used = await shopInvitation(me, usedFor);
    await openShop(
      await account(usedFor, { name: "Marta Ñúñez" }),
      used.token,
      shop,
    );
    const old = new Date(Date.now() - 20 * 86_400_000);
    const expired = await shopInvitation(me, mail(), { createdAt: old });
    const revoked = await shopInvitation(me, mail());
    await owner.query(
      "UPDATE shop_invitations SET revoked_at = now(), revoked_by = $2 WHERE id = $1",
      [revoked.id, me],
    );
    expect(await shopOffer(null, used.token)).toEqual({
      ok: false,
      problem: "used",
      shopName: "Taller Ñandú",
    });
    expect(await shopOffer(null, expired.token)).toMatchObject({
      problem: "expired",
    });
    expect(await shopOffer(null, revoked.token)).toMatchObject({
      problem: "revoked",
    });
    for (const token of [randomUUID(), "", "x".repeat(500)])
      expect(await shopOffer(null, token)).toEqual({
        ok: false,
        problem: "not_found",
        shopName: null,
      });
  });

  it("without a link: the person's own open invitation, by their verified address", async () => {
    const to = mail();
    await shopInvitation(await admin(), to, { shopName: "Frenos La Ñ" });
    expect(await shopOffer(await account(to), null)).toMatchObject({
      ok: true,
      shopName: "Frenos La Ñ",
      mine: true,
    });
    expect(await shopOffer(await account(mail()), null)).toMatchObject({
      problem: "not_found",
    });
    expect(await shopOffer(null, null)).toMatchObject({
      problem: "not_found",
    });
  });
});

describe("opening the shop", () => {
  it("opens it with the person as owner, once", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    const her = await account(to, { name: "Marta Ñúñez" });
    const made = await openShop(her, inv.token, shop);
    const { rows } = await owner.query(
      "SELECT role FROM memberships WHERE shop_id = $1 AND profile_id = $2",
      [made.id, her],
    );
    expect(rows).toEqual([{ role: "owner" }]);
    await expect(openShop(her, inv.token, shop)).rejects.toMatchObject({
      name: "ShopInvitationError",
      reason: "unusable",
    });
  });

  it("refuses another account, and without a link opens the person's own", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    const other = await account(mail(), { name: "Carla Ñ" });
    const e = await openShop(other, inv.token, shop).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(ShopInvitationError);
    expect(e).toMatchObject({ reason: "wrong_account" });
    const her = await account(to, { name: "Marta Ñúñez" });
    expect(await openShop(her, null, shop)).toEqual({ id: expect.any(String) });
  });

  it("refuses a canton that is not an official code, leaving the invitation open", async () => {
    const to = mail();
    const inv = await shopInvitation(await admin(), to);
    const her = await account(to, { name: "Marta Ñúñez" });
    expect(() =>
      openShop(her, inv.token, { ...shop, canton: "Desamparados" }),
    ).toThrow(ZodError);
    const { rows } = await owner.query(
      "SELECT used_at FROM shop_invitations WHERE id = $1",
      [inv.id],
    );
    expect(rows).toEqual([{ used_at: null }]);
  });
});

describe("a person's pending invitation, found by their verified address", () => {
  async function teamInvite(to: string) {
    const ownerId = await account(mail(), { name: "Dueña Ñ" });
    const s = await shopWithOwner(ownerId, {
      name: "Taller Ñ Equipo",
      canton: "103",
      phone: "2222-3333",
    });
    const { rows } = await owner.query<{ id: string }>(
      `INSERT INTO invitations (shop_id, role, email, token_hash, invited_by)
       VALUES ($1, 'mechanic', $2, md5(random()::text) || md5(random()::text), $3) RETURNING id`,
      [s.id, to, ownerId],
    );
    return { shopId: s.id, id: rows[0].id };
  }

  it("a shop invitation first, then a team one; none for anyone else", async () => {
    const to = mail();
    const team = await teamInvite(to);
    const me = await account(to);
    expect(await pendingInvitation(me)).toEqual({
      kind: "team",
      id: team.id,
      shopName: "Taller Ñ Equipo",
      role: "mechanic",
    });
    await shopInvitation(await admin(), to, { shopName: "Frenos La Ñ" });
    expect(await pendingInvitation(me)).toMatchObject({
      kind: "shop",
      shopName: "Frenos La Ñ",
    });
    expect(await pendingInvitation(await account(mail()))).toBeNull();
  });

  it("accepts the team one by its id, for its address only", async () => {
    const to = mail();
    const team = await teamInvite(to);
    const stranger = await account(mail(), { name: "Otra Ñ" });
    await expect(
      acceptPendingInvitation(stranger, team.id),
    ).rejects.toBeInstanceOf(InvitationError);
    const me = await account(to, { name: "Luis Ñ" });
    expect(await acceptPendingInvitation(me, team.id)).toEqual({
      shopId: team.shopId,
    });
    await expect(acceptPendingInvitation(me, team.id)).rejects.toMatchObject({
      reason: "used",
    });
  });
});
